---
slug: weekly-usage-forecast
status: verifying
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
| 26 | Use only hub-timed usage probes for forecast history and keep live event delivery and account eligibility on their existing paths. | A read-only probe already supplies weekly values. One observation clock removes cross-machine replay and ordering from the forecast. | review-round-12 |
| 27 | Anchor the three-hour cap at the latest measured increase and require proven separation in the recent six-hour window. | An unchanged poll cannot move the cap, and adjacent bounds do not prove separate stretches of recent use. | review-round-12 |
| 28 | Use periodic read-only checks, including during live sessions, for weekly forecast history. | Collin selected a regular source of weekly observations without changing the existing live event path. | user |
| 29 | Use the latest valid weekly observation for both Usage and reserve, even if the current eligibility snapshot only has five-hour data. | A newer weekly check can show a shortage, and five-hour-only events must not change weekly headroom. | review-round-13 |
| 30 | Cap the forecast by repeat consumption on both sides of the three-hour boundary. | Each side must support the rate with measured increases separated in time, so one brief spike cannot do all the work. | review-round-13 |
| 31 | Use the chosen provider-reported weekly window for both the Usage display and account placement. | A newer weekly probe showing less than the leave threshold must affect the row's reason and which account Wheelchair chooses. | review-round-14 |
| 32 | Preserve weekly usage without a reported reset for display and account selection. | The provider's weekly percentage still applies to the leave threshold when its refill time is unknown. | review-round-15 |
| 33 | Keep probe-only hard-limit evidence within account placement. | Protect a provider limit learned by the new probes without rewriting session holds or retry behavior. | review-round-15 |
| 34 | Use the freshest reported weekly reading for account selection as well as Usage and reserve. | Collin chose to skip an account when the latest weekly reading crosses the leave threshold. | user |
| 35 | Keep the latest reported probe window separately from timed samples, and carry no new weekly value on a limit-only write. | A provider can report useful weekly usage without a refill date. A limit event does not observe a new percentage. | review-round-16 |

## Spec

```mermaid
flowchart TD
  probe[Check provider usage periodically] --> history[Keep the last day of timed weekly readings]
  probe --> latest[Use the freshest reported weekly reading]
  current[Receive a weekly reading from an agent] --> latest
  history --> evidence{Do readings show sustained use?}
  evidence -- Enough evidence --> rate[Cap the pace using recent usage]
  evidence -- Too little evidence --> reserve[Compare current capacity with the reserve]
  latest --> reserve
  latest --> usage[Show weekly usage in Settings]
  latest --> warning[Warn if usage may run out before refill]
  rate --> warning
  latest --> placement[Check reserve and leave limits when choosing an account]
  rate --> placement
  reserve --> placement
```

### S1. Collect weekly observations independently of current readings

Use the existing hub usage poller to add forecast history from successful provider probes. On unpaused, signed-in accounts whose connector supports a usage probe, use the existing poll interval, attempt throttle, machine selection and read-only probe. Allow weekly observation while sessions are live, even where the existing poller only publishes current readings while idle. A recent accepted weekly probe sample and probe attempts govern this cadence. A turn reporting only a five-hour value cannot delay the weekly probe. Preserve the existing poll trigger whenever it would run sooner.

Record forecast observations in the existing hub usage store, per account. Use the hub's pre-request timestamp as the sample time, including for a machine on a different clock. From each successful probe, retain the latest valid weekly window for display and placement, including a finite percentage in [0, 100] with a null reset. For the forecast history, append only a finite percentage in [0, 100] with a valid future reset. A null-reset probe updates the latest weekly probe window without appending a timed sample. Recheck account presence and pause state after the call. Reject duplicate or older observations. Start a new series when the probe's weekly reset changes or the reported percentage decreases. Keep the last 24 hours, at most 512 consecutive equal-value runs per account. For each run keep the percentage and the first and last observation times. When trimming, keep both endpoints of any run whose last observation remains in range. This preserves actual bounds on increases. Legacy stores begin with empty forecast history.

Keep existing current snapshots and the five-hour eligibility path. A forecast-only probe does not publish current window values when the existing live-account rule would skip publishing. When publishing an ordinary probe result, compare the current snapshot to the one at probe launch inside the queued write. If a live reading changed the snapshot while the probe ran, retain it regardless of machine timestamp. A current provider reading is never rejected merely because it came from another machine. Leave machine hooks, delivery and the Codex turn-reading path unchanged. For weekly display, reserve and placement, retain the last valid weekly window from accepted current readings separately, recording hub receipt before event queues for ordering against probes. A five-hour-only reading does not replace that weekly value. Mark the existing synthetic snapshot write for a limit event as limit-only, so copying prior windows to attach the hold cannot publish a weekly observation or refresh its order. A genuine reading carried on the same event is processed separately. If the current-weekly record has not been created for a legacy account, retain its prior usable weekly window with its existing timestamp before a five-hour-only or limit-only snapshot write could obscure it. An ordinary probe uses its hub start time for weekly observation order. If a legacy store has no separate weekly value, use its current weekly reading and timestamp where valid. Update the viewer router to reflect live forecast probes.

When a probe's window values cannot be published through the existing snapshot path, preserve any future `limited_until` from that probe in separate account hold data. Keep its timestamp on the hub clock. Use the latest positive probe hold for that account until its reported expiry, alongside any existing account hold. New placement and initial account-switch ranking must respect both, using the later active expiry for retries. A normal reading or a session's shorter limit cannot erase the probe hold. Continue using the existing snapshot limit merge and session-limit handling for ordinary readings and limit events. The new hold affects account eligibility only. It does not change the timestamp already governing a paused session or schedule a retry of its switch.

### S2. Estimate the provider's weekly risk

For each account, choose the freshest valid provider-reported weekly window before applying expiry from the separate current-weekly and probe observations, using their hub timestamps. A finite weekly usage percentage in [0, 100] with no reset is a valid window for current usage, ranking and eligibility. It does not expire merely with time and contributes no refill date or forecast sample. Prefer the current-weekly observation when times tie. Use the same weekly value in the Usage provider bar, expanded account row, Settings Accounts weekly line, run-out projection, reserve, account eligibility, ranking and retry-time calculations. Preserve the existing threshold rules and use current readings for the five-hour window and hard limits. If the chosen observation has expired, represent the week as zero used with no next reset, matching the current display at expiry. An older observation cannot reappear merely because the newest one expired. If there has never been a valid weekly observation, show no reading. Publish the chosen weekly window additively in the account summary. An explicit null means no weekly reading and must not fall back to the old snapshot. Older responses without the added field still use the existing row fields.

Forecast only from the current probe series with a future reset. Suppress a probe series if a newer unexpired current-weekly observation has a known reset at least one minute away from the probe reset. An expired current-weekly window cannot veto a fresh probe series after refill. Bound an increase by the last actual observation of the lower percentage and the first actual observation of the next higher percentage. Count it only if both bounds are within the prior 24 hours. Do not infer consumption across a reset, before a first sample or from a synthetic zero. Use active non-spend accounts and the same weights as current provider capacity.

Require two increases whose bounds place strictly more than five hours between them. The later increase must be fully bounded in the prior six hours. The increases may be on different accounts. For each qualifying pair, measure the weighted rate between the earlier interval's lower bound and the later interval's upper bound. Sum only increases fully bounded by this range, then divide percentage points by 100, total provider capacity and elapsed hours.

For the cap, take the two consecutive three-hour ranges ending at the latest counted increase's upper bound. Require that increase to end no more than three hours before evaluation. An increase contributes to its range's total only if fully bounded by that range, and if at least one increase fully bounded by the opposite range is separated from it by at least 30 minutes between the earlier interval's upper bound and the later interval's lower bound. Require each range to total at least two percentage points of provider capacity, inclusive within one trillionth of a capacity fraction. Divide each range's consumption by three hours. Cap the highest qualifying overall pair rate at the lower of the two recent rates. A single brief spike does not establish evidence for both ranges, even if earlier use established the five-hour separation. An unchanged sample can tighten a later interval's bounds but does not move the cap when it arrives.

With a positive rate, calculate projected run-out from the same chosen weekly headroom used by the bar and reserve and compare it with the earliest known future refill, as today. Without supported evidence, show no run-out date or forecast warning. With unchanged account capacity, refill and observations, clock time alone cannot raise the rate or risk. A refill can change the nearest refill horizon and therefore the warning. Reuse the same estimate in Usage, new-session placement and the existing immediate account switch.

### S3. Use the estimate for warnings and placement

Use the provider rate from S2 for both the Usage warning and the margin used by both new-session placement and live account switching before the earliest refill. When the estimate is unavailable, compare the current left with the configured reserve margin if current left and a future refill are known. A role's forecast-driven holdback can disappear when evidence goes stale or the rate slows. Existing role exemptions, reserves, provider selection, hard limits, leave thresholds, account refills, and actual low-usage alerts keep their behavior. Missing history cannot override an account's current eligibility.

The live-switch decision at the provider limit uses this forecast. When it does not switch, the existing limit-expiry Continue path applies. Automatic retries after a forecast hold clears belong to the follow-up.

Keep the current Usage layout and below-threshold notice. Update the **Keep for leads (%)** hint to explain that the reserve compares projected left at refill when an estimate exists, and current left when a refill is known but there is no estimate. Phrase the amber forecast as an estimate conditional on observed sustained pace, keeping the estimated run-out time and the first refill visible. A forecast alone may set the Settings dot subject to the current seen rules. During history collection, show current usage normally with no forecast warning. Explain the difference between observed usage, the forecast and actual limits in the agent models guide and guide index, including why a short burst can show consumption without a run-out warning. Update the existing account-limit answer to describe how the reserve affects an immediate switch and how the original account continues at expiry if it stays in place. Update the Settings guide answer about reserving capacity for leads to describe both comparisons, which require a known future refill. Update existing guide source references if the relevant code moves.

### S4. Validation

- `node --test viewer/test/app-usage.test.js viewer/test/app-balancer.test.js viewer/test/app-switch.test.js viewer/test/app-hub.test.js viewer/test/app-openrouter-usage.test.js viewer/test/char-hub-dispatch.test.js machine/test/name-guard.test.js`
- `npm --prefix viewer run test:browser -- test/app-accounts.spec.js test/app-settings.spec.js`

Run the other file-specific test-picker commands for the implementation's files. Use controlled timestamps for these cases.

- A five-hour burst with ample headroom, a 30- or 50-point burst followed by a brief one- or two-point return (including a return that could reuse its earlier increase for both gates), and two recent adjacent increases that could have occurred at their shared boundary even after a separated earlier increase. None establishes a weekly shortage by itself.
- Sustained four-point-per-hour use with a near refill and delayed evaluation after observations every 90 minutes. Cross-account sustained work with sufficient observations can qualify. A burst split across accounts cannot qualify without the required elapsed separation.
- Three-hour cap tests with paired increases wholly inside, outside and spanning range boundaries. Include a late isolated spike with older activity that does not support its rate. Pin the inclusive two-point gate and a just-below case. An unchanged reading at a fixed evaluation time leaves the cap anchored, and a five-hour-only event cannot move it or change the weekly value used for reserve. Aging evidence cannot trigger holdback at a fixed refill horizon. A refill can change the comparison horizon. A live account spanning refill can build a fresh forecast while its last live weekly window is expired.
- No artificial samples from a reset, an isolated higher reading after a long gap, a percentage drop, or a legacy store. Verify actual bounds for compacted observations and enforce history retention.
- A live Codex account with frequent five-hour-only reads still collects weekly probe observations. A probe finishing after a newer current reading cannot replace it, including if the machine's clock is slow. A future limit carried on that probe still holds the account for placement until its expiry, even if the current snapshot was preserved. A shorter session fallback cannot erase it, and existing session expiry behavior is unchanged. A newer current report on a different machine is not suppressed near the configured leave threshold.
- Test the Usage forecast, including a newer probe that shows more usage than an old live reading, and verify the same weekly value in the provider bar, expanded account row, Settings Accounts weekly line, ranking and leave-threshold reason. Test that a live forecast-only probe at 92% with no reset is visible and fails the 10% leave check without adding a timed sample. A limit-only snapshot write cannot supersede a newer probe weekly value. Cover the newest window expiring both with and without an older reset-less observation. Distinguish expiry from no provider observation. Test the forecast-only Settings dot with current left above the notification threshold. Removing forecast evidence clears the unseen dot. Preserve actual low-usage alerts and the current reserve comparison. Check that a supported estimate affects configured new starts and the initial account switch, and existing Continue behavior works at the original expiry.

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
| Mechanics | major | Rare path: a machine's saved limit input can regress on an out-of-order raw hook. | accepted-risk | Forecast history moved off the live hook path in Decision 26. |
| Mechanics | minor | Rare path: a legacy spool filename can order a reading too late. | accepted-risk | Forecast history moved off the live hook path in Decision 26. |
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
| Intent | major | An earlier increase can let a shared-boundary burst pass. | upheld | S2 requires a separately proven recent gap, and S4 includes earlier qualifying evidence. |
| Intent | major | A slow-clock turn can be overwritten by a probe already in flight. | upheld | S1 checks for a snapshot change inside the queued probe write. |
| Intent | major | Frequent five-hour-only events can starve weekly probes. | upheld | S1 uses weekly probe cadence independently of those events. |
| Intent | major | The cross-machine guard can discard current usage across the leave threshold. | upheld | S1 removes that guard from current readings and uses one hub clock for forecast samples. |
| Mechanics | blocking | A flat reading can move the cap and change rate at a fixed time. | upheld | S2 anchors at the latest increase, and S4 checks a flat reading. |
| Mechanics | major | Two adjacent recent intervals can describe the same brief burst. | upheld | S2 requires proven recent separation. |
| Mechanics | major | The normal timestamp sort can accept an older probe after a newer live reading. | upheld | S1's queued snapshot check protects the live reading. |
| Mechanics | major | A five-hour-only update can move the cap backward. | upheld | S2 takes its anchor from forecast history only. |
| Mechanics | major | A rejected probe observation can lose a genuine hard limit. | upheld | S1 records explicit provider limits independently. |

### Round 13 — 2026-12-05

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol), cross-family: no.

**Changed since the last round:** Collin chose periodic read-only forecast checks. Use hub-timed probe observations for history, preserve current live readings during an in-flight probe, and carry explicit provider limits separately. Anchor the three-hour cap at the latest increase and require recent measured separation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A stale live percentage can hide a shortage already measured by probes. | upheld | S2 uses the freshest weekly observation for both reserve and Usage. |
| Intent | major | Earlier activity can make an isolated burst supply the whole cap. | upheld | S2 requires weighted support in both adjacent recent ranges with proven spacing. |
| Intent | major | An expired live window can veto probe history for a fresh week. | upheld | S2 vetoes only from a newer unexpired current window. |
| Intent | minor | Provider bars and expanded rows can use different weekly observations. | upheld | S2 has both use one weekly source. |
| Intent | minor | The viewer router describes idle-only polling. | upheld | S1 includes the router entry. |
| Mechanics | blocking | The same pair can satisfy both timing rules despite a short return. | upheld | S2 requires weighted evidence in both recent ranges, separate in time. |
| Mechanics | blocking | A five-hour-only update can change weekly left by replacing a weekly snapshot. | upheld | S1 retains the accepted weekly observation independently. |
| Mechanics | major | Expired current data can hold back the new series after refill. | upheld | S2 ignores expired windows for the veto and S4 covers live rollover. |
| Mechanics | major | A shorter fallback limit can overwrite an outstanding longer provider limit. | upheld | S1 preserves the later account expiry and uses it for the limited session. |
| Mechanics | minor | The viewer router needs the change in polling ownership. | upheld | S1 names the router update. |

### Round 14 — 2026-12-05

**Lanes:** intent (Claude / claude-opus-5-5), mechanics (Antigravity / gemini-4-neon), cross-family: yes.

**Changed since the last round:** Use the freshest valid weekly observation consistently for Usage and reserve, independent of five-hour-only events. Preserve the longest effective hard limit. Require separated consumption in both three-hour ranges to support the capped rate.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The displayed freshest weekly value can disagree with account eligibility and ranking. | upheld | S2 uses the same weekly headroom for display and placement, including wait calculations. |
| Intent | minor | A guessed hold can outlast a newer measured provider reset. | upheld | S1 distinguishes observed resets from estimated holds. |
| Intent | minor | Run-out could still use snapshot-based headroom. | upheld | S2 explicitly uses the same chosen value. |
| Mechanics | minor | All-expired weekly observations have an ambiguous provider and account display. | upheld | S2 specifies the existing zero-used expiry result and an explicit null for no reading. |

### Round 15 — 2026-12-05

**Lanes:** intent (Claude / claude-opus-5-5), mechanics (Antigravity / gemini-4-neon), cross-family: yes.

**Changed since the last round:** Use selected weekly observations for ranking, eligibility, reserve and display. Allow a measured reset to correct an earlier guessed hold. Preserve the existing all-expired display and distinguish it from a missing weekly reading.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Valid reset-less weekly use can disappear from display and eligibility. | upheld | S2 retains its weekly value and excludes it only from timing evidence. |
| Intent | minor | A corrected account hold leaves the session's own timestamp out of sync. | upheld | S1 keeps new probe-only holds in account placement and preserves existing session release. |
| Intent | minor | Matching a candidate reset does not prove a hold's source. | upheld | S1 removes general hard-limit provenance rather than inferring it. |
| Intent | minor | General limit provenance and release change more than the forecast needs. | upheld | S1 preserves the existing current-reading and session-limit paths. |
| Mechanics | minor | The Settings Accounts weekly line can disagree with Usage. | upheld | S2 and S4 use the selected weekly source in both places. |

### Round 16 — 2026-12-05

**Lanes:** intent (Claude / claude-opus-5-5), mechanics (Antigravity / gemini-4-neon), cross-family: yes.

**Changed since the last round:** Collin confirmed that placement uses the freshest reported weekly reading. Retain valid weekly usage even if the reset is unknown, align both Settings views, and preserve probe-only hard limits for placement without changing paused-session recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Expiry-first selection can restore an older reset-less reading. | upheld | Selecting the freshest first follows Collin's placement decision. Supported probe and live reports can differ in reset availability. S2 specifies that order. |
| Mechanics | major | A reset-less live probe has no path into freshest-weekly selection. | upheld | S1 saves the latest probe window separately from timed history. |
| Mechanics | major | A synthetic limit-only write can promote stale weekly data over a newer probe. | upheld | S1 prevents limit-only writes from publishing or reordering weekly observations. |

### Round 17 — 2026-12-05

**Lanes:** intent (Claude / claude-opus-5-5), mechanics (Antigravity / gemini-4-neon), cross-family: yes.

**Changed since the last round:** Preserve a reset-less probe window without making it a timed sample. Select the latest weekly value before applying expiry. Keep limit-only writes from promoting an old reading.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

Both reviewers reported no findings.

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky — Store weekly observations and calculate weekly reserve | `viewer/app/usage.js`, `viewer/test/app-usage.test.js` | Standard / gpt-6.1-terra | wc-fcd4be3c51e4-worker-6 | `node --test viewer/test/app-usage.test.js viewer/test/app-openrouter-usage.test.js` | done |
| T2 | tricky — Connect periodic probes and both placement paths | `viewer/app/{usage-poll,hub,sessions,balancer}.js`, `viewer/AGENTS.md`, `viewer/test/{app-balancer,app-switch,app-hub,char-hub-dispatch}.test.js` | Standard / gpt-6.1-terra (high) | wc-fcd4be3c51e4-worker-9 | S4 Node command and focused placement fixture | done |
| T3 | tricky — Show forecast and weekly usage in Settings and guide | Settings page and two specs, agent models and Settings guides and index | Standard / gpt-6.1-terra | wc-fcd4be3c51e4-worker-8 | `npm --prefix viewer run test:browser -- test/app-accounts.spec.js test/app-settings.spec.js` | done |
| T4 | tricky — Preserve a known retry floor when another window has an unknown refill | `viewer/app/balancer.js`, `viewer/test/app-balancer.test.js` | Light / gpt-6-luna | wc-fcd4be3c51e4-worker-10 | `node --test viewer/test/app-balancer.test.js` | done |
| T5 | tricky — End a forecast series at a changed known probe reset | `viewer/app/usage.js`, `viewer/test/app-usage.test.js` | Standard / gpt-6.1-terra | wc-fcd4be3c51e4-worker-11 | `node --test viewer/test/app-usage.test.js viewer/test/app-openrouter-usage.test.js` | done |
| T6 | tricky — Keep superseded probe evidence out after live-window expiry | `viewer/app/usage.js`, `viewer/test/app-usage.test.js` | Standard / gpt-6.1-terra | wc-fcd4be3c51e4-worker-12 | `node --test viewer/test/app-usage.test.js viewer/test/app-openrouter-usage.test.js` | done |
| T7 | tricky — Apply the timing-only ceiling when the cap anchor ages backward | `viewer/app/usage.js`, `viewer/test/app-usage.test.js` | Standard / gpt-6.1-terra (high) | wc-fcd4be3c51e4-worker-14 | Usage and OpenRouter Node checks plus the two timing replays | done |

## Log

- Ready check passed on the hub machine. The service version matched the hub checkout and Codex preflight passed.

- 2026-12-05 — T1 and T3 reached Gemini's provider quota before committing. Replaced the sessions at Standard on Claude, retaining their isolated worktrees and draft changes.
- 2026-12-05 — T1 hit the Claude weekly quota before reporting. Resumed the isolated checkout with the GPT Standard lane.
- 2026-12-05 — T2 hit the Claude weekly quota before reporting. Resumed the isolated checkout with the GPT Standard lane.
- 2026-12-05 — T3's two-spec browser run passed on the scratch integration copy before Claude reached its weekly quota. Resumed the same worktree using the GPT Standard lane to review, commit and report.
- 2026-12-05 — Choice: T1, usage.js: Attach forecast context to the placement readings map with a non-enumerable Symbol.
- 2026-12-05 — Choice: T1, usage.js: Compare probe launch and current snapshots structurally inside the usage queue.
- 2026-12-05 — Choice: T1, app-usage.test.js: Seed persisted histories directly for deterministic multi-account and retention fixtures and pause the named Claude fixture in the machine-selection test.
- 2026-12-05 — T1 accepted (band: self): 44 targeted tests passed. Delayed sustained use, burst, aging and flat-reading fixtures passed independently, and 250 multi-account histories matched an exhaustive rate calculation.
- 2026-12-05 — T2 retry: the second integrated gate passed 273 tests. The forecast switch control had two eligible accounts, because the fixture omitted the original account limit that precedes a real switch call. The replacement brief specifies that limit and raises Standard effort one step.
- 2026-12-05 — Choice: T2, usage-poll.js: Read publication eligibility and the current snapshot for each fallback machine request.
- 2026-12-05 — Choice: T2, char-hub-dispatch.test.js: Use a Kimi fixture to cover the existing fallback across machines.
- 2026-12-05 — Choice: T2, app-hub.test.js: Stub the event handler and thread-lock callback to pin the receipt timestamp.
- 2026-12-05 — Choice: T2, app-balancer.test.js and app-switch.test.js: Use a 30% reserve and evenly spaced historical observations, assert the forecast premise, and give the switch control the same initial provider hold.
- 2026-12-05 — T2 accepted (band: self): 275 tests passed in both scratch integrations with T1 in the checkout that the nested Git fixture clones. The passing placement case uses the same hard limit in the forecast and no-evidence scenarios.
- 2026-12-05 — During integration, found that the legacy unknown-reset fallback masked the known retry time when the new reset-less weekly reading and a known account hold both blocked placement. Added T4 for S1’s later-active-expiry rule.
- 2026-12-05 — Choice: T3, settings.js: Put the raw snapshot timestamp beside the five-hour value when a separate weekly value is supplied.
- 2026-12-05 — Choice: T3, app-accounts.spec.js: Use a persisted 60%-used reading and five observations to exercise the real hub, with route fixtures for null and legacy response compatibility.
- 2026-12-05 — Choice: T3, app-settings.spec.js: Verify the account card and table against present, null and absent weekly fields in one test.
- 2026-12-05 — T3 accepted (band: self): The worker’s final two-spec gate passed 386 checks with two skipped. My two-spec rerun passed 386 checks, and my follow-up on the final warning wording passed all ten matching Chromium and Firefox cases.
- 2026-12-05 — Choice: T4, app-balancer.test.js: Assert existing hard-limit reason precedence when a reset-less week and an explicit limit both block the account.
- 2026-12-05 — T4 accepted (band: self): 53 tests passed independently, including the later known retry expiry and the Settings summary for a 92% weekly reading with no reset.
- 2026-12-05 — Choice: guide integration: Remapped shifted source links from the approved tree and clarified current weekly use, provider limits, reserve and the separate placement threshold.
- 2026-12-05 — Verification attempt 1: requested a Claude verifier and the hub assigned GPT. Its 275 Node checks and 386 browser checks passed. The verifier found, and I reproduced, a stale-series reserve hold after a newer observation reported a different, already-expired known reset. Recorded T5 as required by the Spec.
- 2026-12-05 — Choice: T5, app-usage.test.js: Use two equally weighted accounts, with the second at 90% usage and an 80-hour refill, to make reserve release observable.
- 2026-12-05 — T5 accepted (band: self): 45 targeted checks passed. The independent reset fixture went from a 20% reserve hold with stale evidence to zero pace and eligibility after the changed expired reset. The arithmetic oracle still matched all 250 histories.
- 2026-12-05 — Verification attempt 2 confirmed the changed-probe-reset fix with 276 Node and 386 browser passes. It separately found that expiry of a conflicting live report can revive older evidence with fixed headroom and refill. The recorded-time correction preserves fresh, post-refill timed evidence.
- 2026-12-05 — Choice: T6, app-usage.test.js: Exercise fresh post-refill observations and an already expired live window in one fixture. Use weekly values of 48% and 76% to hold provider headroom at 38% across the conflicting live reset.
- 2026-12-05 — T6 accepted (band: self): 47 targeted checks passed. The verifier's prior failing reproduction now stays at 38% headroom with the same refill, no forecast warning, and no reserve hold before or after live-window expiry. The changed-probe-reset regression and 250-history oracle still pass.
- 2026-12-05 — Verification attempt 3 confirmed both earlier fixes, passed the Spec and file-specific checks, and found a clock-only anchor regression on timed-series expiry and 24-hour aging. Recorded both reproductions and asked the lead to settle the conservative anchor guard in REMEDIATION-3.md.
- 2026-12-05 — The lead approved the timing-only ceiling for a backward cap anchor. Keep the normal cap and take the lower rate using eligible evidence at the newer bound. The bound contributes no measured consumption.
- 2026-12-05 — T7 retry: both clock-only replays and 16,000 randomized fixed-horizon clock steps passed on the draft, but the positive test asserted a rate below the ceiling when it equaled that ceiling. The replacement brief supplies the exact rate and bound spacing.
- 2026-12-05 — Choice: T7, usage.js: Exclude timing markers at or after the series reset, since they could not qualify at capture.
- 2026-12-05 — Choice: T7, app-usage.test.js: Seed controlled persisted histories for replay, then record flat and increasing probes to demonstrate release of the timing ceiling.
- 2026-12-05 — T7 accepted (band: self): 48 targeted checks, both verifier replays, and 16,000 randomized fixed-horizon clock steps passed. The updated tests measure the positive lower cap and the estimate rising when later eligible evidence arrives.
