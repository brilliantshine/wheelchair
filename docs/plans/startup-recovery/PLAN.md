---
slug: startup-recovery
status: ready-for-review
created: 2026-12-05
---

# Recovering a waiting lead start

**Idea:** `IDEA.md`. Current code and the earlier review findings are mapped in `MAP.md`. The parent shipped waiting and failed-start notices in `docs/plans/assistant-updates/PLAN.md`, Spec 1. Startup recovery was split out in its Decision 23. The earlier proposed rules are in that plan at commit `1e29421ce`.

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode and recover accepted starts up to launch dispatch. | Collin chose Thorough and confirmed the scope. | user |
| 2 | Require explicit sign-out evidence and identify an eligible account and its machine. | A failed check or an account at its usage limit gives the user no reason to sign in. | defaulted |
| 3 | Keep one sign-in card per account and machine for the life of each waiting start. Close it when its blocker ends. | Repeated retries should leave the user with one next step while preserving the original notice. | defaulted |
| 4 | Run a shared background retry with bounded preflight, preserving the existing dispatch boundary. | A slow refresh or a brief disconnect before dispatch should neither delay acknowledgements that trigger the retry nor consume the accepted start. | defaulted |
| 5 | Offer the existing Settings sign-in flow from an open request, even when the login poll reports signed in. | A conclusive preflight refusal can disagree with a login poll. | review-round-1 |
| 6 | Check background support on a lightweight machine endpoint and run both machine preflight modes asynchronously. | An older service or a concurrent short preflight can otherwise block the machine. | review-round-1 |
| 7 | Recheck current eligibility just before dispatch. Preserve new requests during restart cleanup and allow a fresh request after a blocker clears and recurs. | Settings can change while a retry is waiting, and a prior dismissal should only cover its occurrence. | review-round-1 |
| 8 | Reuse the existing needs card, link style and sign-in UI without a mockup. | The visible change is a link to a preselected account and machine in the existing Settings flow. | defaulted |
| 9 | Keep full status subprocess probes asynchronous and defer pinning the lead until promotion. | A slow probe must leave readiness and preflight cleanup available. A provisional choice should not change future retries. | review-round-2 |
| 10 | Revalidate model eligibility after preflight and both special-lead switches at promotion. Bind Settings sign-in to the open request. | Changes made while a retry or a Settings tab is open must apply before the next action. | review-round-2 |
| 11 | Report verified absence of a named credential slot from current machine inventory. | A newly created named account can be unsigned on this machine before its directory exists. | review-round-2 |
| 12 | Return completed status observations within the hub’s deadline and check the service version on every background retry, including waits with no selectable account. | A slow probe should not hide a ready account or an upgrade that can unblock the wait. | review-round-3 |
| 13 | Check the lead’s current tier and settle an opted-out pending start through stop. | Recovery must use current Settings and honor a switch already saved before a hub restart. | review-round-3 |
| 14 | Show the provider label and require an open request for each sign-in action started from it. | Several accounts can be named default, and an old Settings tab should not restart login after its request closes. | review-round-3 |

## Spec

### 1. Diagnose a waiting lead with explicit evidence

- Reuse the existing lead provider order and pin, configured models, enabled providers, unpaused accounts and canonical target machine. Preserve account selection, usage and capacity behavior. Add an optional explicit login observation to connector status and the machine-account cache, independent of the scheduling `logged_in` flag. Use a completed provider-specific sign-out response or conclusive missing credentials check. Timeouts, execution or parse errors, legacy responses without evidence, missing or unready tools, and retry-local account exclusions never establish sign-out. Where a connector has no dependable signed-out result, report unknown. Publish only the classification and existing machine/account metadata. Keep raw probe and preflight output out of cards and assistant notices.
- For connectors whose named accounts use credentials isolated to the managed account directory, a current machine’s completed inventory can also confirm that a configured account does not yet have a credential slot. Include inventory completeness and which valid account slot names exist in authenticated machine status. Treat a successfully enumerated slots directory, or a confirmed absent root, as complete. An existing slot without a valid marker or a completed login observation is unknown. A failed read or legacy response without complete inventory is unknown. Use this evidence only for configured accounts whose tool is ready. Account selection does not create or seed slots.
- On a lead's initial wait and on retries, if no account was selected and every eligible account with a ready tool is explicitly signed out, request sign-in for the first eligible ready account in the existing provider order, using a stable order within the provider. Require at least one such account. A ready account with capacity pressure or unknown evidence prevents this diagnosis. Ignore missing or outdated fallback tools when a ready account supplies a sign-in path. If no eligible tool is ready, report a known installation or upgrade blocker using the existing readiness information. If a version check is still pending and could yield a ready tool, wait for its result. Keep provider and model Settings blockers and the ordinary retry when evidence is inconclusive. On a known outdated machine service during the pre-launch check, keep the start pending and tell the user which service to update once for that blocker.
- An exit 2 from either preflight on a background retry supplies direct sign-in evidence for the tested account on the target machine, even if an otherwise eligible fallback is waiting for capacity or its check fails transiently. A launchable fallback proceeds and closes the sign-in requests in the promotion save. Retry exclusions are local to the retry and do not overwrite shared login evidence or prevent other starts from considering the account. A preflight pass applies only to the specific tested account and machine.

**Targeted check:** `node --test viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-switch.test.js`. Extend the machine and hub fixtures to cover explicit CLI sign-out, a newly configured unseeded account alongside a signed-out default, failed inventory, an unverified present slot, failed or timed-out and legacy probes, capacity, a pending version check, upgrade, and ready signed-out provider with an uninstalled fallback. Check definitive refusal on either preflight and a transient or capacity-blocked fallback. Confirm existing selection and account switching still work.

### 2. Keep the accepted start through a slow check or brief disconnect

- Give the hub one tracked in-flight retry pass shared by initialization, the periodic timer, machine usage events, and idle usage polling. Schedule it after the triggering state is persisted and outside the event's thread lock. The calling API or event handler acknowledges its own work without waiting for the pass, and the hub serves requests while preflight is running. Include the pass in shutdown tracking and prevent new passes after close. The triggering event and unrelated threads do not wait for preflight. Other operations on the same thread still serialize through that thread’s existing lock. Keep creation order and re-read waiting state inside the per-thread lock. A coalesced trigger can rely on the next periodic pass if its newly recorded state arrives after the current pass has visited that thread.
- Use the longer preflight mode on the two possible preflight calls only when the hub’s background pass retries an already accepted waiting lead. An explicit restart can also reuse a waiting record and still uses the short path. Keep the existing explicit-session-start relay, account-switch and approval request protocol and caller deadlines. Return a typed, allowlisted preflight result through the hub client. Exit 0 succeeds, exit 2 requires sign-in, and exit 1, command timeout, transport failure, unrecognized exits or missing result evidence are retryable. An older machine's generic error supplies no sign-in evidence. Distinguish a known machine upgrade blocker from an uncertain response. Prevent a retryable first result from bypassing the existing fallback selection or becoming a final failure.
- Add an authenticated lightweight machine readiness endpoint returning the service version and support for background preflight without running login, usage or CLI version probes. Use it at entry to a background retry after admission, before account selection, including when there may be no selectable account. Use it again at the pre-launch check, and handle a machine replacement between a readiness response and the background call as a pending wait. Use a distinct authenticated background preflight endpoint so even a service replaced between requests cannot interpret an extended check as legacy short preflight. Explicitly unsupported or outdated machines stay pending with the one upgrade instruction. An unreachable or malformed readiness response stays a transient wait. A 404 from the legacy service on the new route means it lacks support.
- Run the full status route’s external login and CLI/version probes asynchronously with bounded subprocess waits, preserving its existing public fields and scheduling interpretation. Keep fan-out bounded as concurrent full-status requests arrive. Give the whole machine-side snapshot a deadline of at most 12 seconds, leaving time for the hub’s existing 15-second account status deadline. Return completed observations and known readiness at that deadline, treat unfinished, failed, or unstarted observations as unknown, and bound or cancel unfinished subprocesses. Unknown readiness must not be treated as a confirmed missing tool. Keep enough parallelism for a ready account's observation to finish while another probe hangs. This change lets lightweight readiness and background preflight timeout/cleanup run while a full status CLI probe is in progress. The lightweight route itself does not call full status.
- Run both machine preflight paths asynchronously so contention for the same account lock cannot block the service event loop. Keep the short route’s request and response format and caller deadlines, and bound its lock wait within the normal short request window. A short request that has already begun a refresh can finish its atomic write-back even if the caller times out. Use a dedicated process group and a wall-clock deadline of at most 90 seconds for the background command and 100 seconds for its hub request. Bound the lock wait, reserving time for the existing refresh timeout and local write-back before starting an exchange. A lock timeout returns a transient result before refreshing. At the command deadline terminate the group, including the lock waiter and refresh subprocess, and wait for cleanup before returning a timeout. Keep the account lock and atomic replacement contract, and validate the account directory on both routes.
- If a background retry of a waiting lead cannot get a valid response from the lightweight pre-launch readiness check, return a waiting outcome without calling `/v1/sessions`. Do the same for a transport failure in other required pre-launch machine checks and for the existing previous-session-still-stopping wait. Keep the same durable session identity, pending payload, and queued first message. The next pass retries the same accepted start. Automatic project-lead recovery that has already recorded a wait treats these outcomes as waiting and keeps its queued messages and replacement attempt. After preflight, recheck account/provider/model eligibility before resolving the selected model. If account, provider or model eligibility was revoked, including when model resolution itself detects a newly disabled model, clear any now-ineligible request and return a waiting outcome. Keep the pending start and let the next pass choose again. If the current lead tier changed during the retry, return to waiting and let the next pass resolve against the current tier. Immediately before the promotion save, verify that the resolved tier, model and eligibility still match current Settings and apply current project admission. Check both special-lead switches before retrying and again at promotion. If the relevant switch is off, stop the waiting record under the thread lock through the existing stop lifecycle, close its open requests in the same save, and retain its queue. Do not defer this to a settings stop task that could be lost. On hub initialization reconcile already-off special leads that are waiting using local state before scheduling background retries. Re-enabling can start a new lead through the existing path. A definitive policy refusal follows the existing stop or refusal path and closes requests when it ends the wait. Persist the selected provider and CLI with launch promotion on a background retry, so an earlier waiting save can never pin an unpinned lead to a provisional choice. Explicit starts keep their existing path. The existing starting save and dispatch path still owns failures and uncertain delivery once the launch is committed, including same-attempt resume behavior. Transient waits add no failure notice.

**Targeted checks:**

- `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/project-lead.test.js`. Hold preflight past the former five-second deadline and return exit 2. Use a controlled fixture deadline where needed. Verify the initial API and machine usage event can finish while the retry is held, idle polling and overlapping triggers share one pass, shutdown awaits it, and an unrelated explicit agent start uses the original relay path. Assert an unrelated thread’s event can finish and a later operation on the same thread remains serialized. With a legacy machine and no selectable account, confirm the accepted start stays pending, receives one upgrade instruction and sends no preflight or launch. Also verify an accepted start can use a healthy account when the full-status result contains another account’s timed-out observation, and confirm that after selection the retry calls lightweight readiness without calling full status. Change account eligibility, set the selected model to Not used, change lead tier with both slots configured, and turn Project leads or Personal assistant off while preflight is held. Verify revoked choices stay out of dispatch, a tier change uses the new slot, a model revocation preserves the automatic replacement attempt and queue, and a wait saved after a provisional selection leaves an unpinned lead free to use a fallback. Restart the hub with an off setting and a saved pending special-lead start and verify that it stops, clears open requests and preserves its queue without dispatch, including after re-enabling. Drop the pre-launch readiness request and reconnect. Check the name, pending payload, and first message are preserved, there is no early dispatch or failed notice, and exactly one start delivers the original queue. Exercise the same retry in automatic project-lead recovery and keep the existing definitive and uncertain post-dispatch checks.
- `node --test machine/test/service.test.js machine/test/name-guard.test.js` and `bash codex/test/run.sh`. Hold the account lock beyond a shortened fixture deadline, verify no refresh starts, and verify the command group is gone at timeout. Against the real service with fake CLIs, hold a full-status login probe open alongside an extended preflight for an account. Verify lightweight readiness succeeds and the background deadline still reaps the command group before the full-status probe completes. Check that full status returns a completed healthy account and an unknown for the held probe before the hub deadline. Also send a short preflight for the same account and verify the service still answers unrelated requests. Retain short-mode response and error coverage. Use fixture credentials and a stub token endpoint.

### 3. Keep sign-in requests current and reuse the assistant notice

- Store the current system needs card ID under the pending start's account ID and canonical machine ID. Keep the card identity across retries and hub restart while the blocker persists, and name the provider, account and machine in the card and assistant notice. The notice links to the thread, where the open card offers a link to Settings → Accounts with that pair preselected. From there a deliberate Sign in action opens the existing sign-in flow even when the generic poll says signed in. Navigation alone does not start login. Bind this action to the thread and exact request card ID. On the action’s POST serialize admission with closure under the thread lock and validate that the card is the open occurrence for a live waiting start and that the account and machine still match and are eligible. Use the saved IDs rather than trusting a client-selected pair. Carry the request identity through every attempt opened from that Settings action, including Start again. A dismissed, resolved, retracted or superseded request, or an ineligible target, makes that action unavailable before any machine login call. Keep the ordinary Settings sign-in path independent of requests. Use existing assistant notice eligibility and settings. A dismissal closes the card but keeps its identity for that occurrence. Repeated evidence while the blocker persists creates one request and notice in total. A verified clear or loss of eligibility ends the occurrence, so a later actionable recurrence or fresh pending start can ask again. Old tagged preflight cards have no account-specific evidence. On the first retry of that waiting record, close any such stale card and let the current evidence produce a specific request.
- Resolve open requests under the thread lock, in the same save as launch promotion, cancellation or another terminal transition out of the wait. Reconcile account eligibility at the next retry even if capacity prevents preflight. Close requests for paused or removed accounts or accounts no longer eligible under current provider/model selection. A temporary loss of reachability or tool readiness cannot establish recovery. While the start remains waiting, close a request backed by a preflight refusal only after the same account passes preflight. For a probe-only request, a conclusive sign-in observation for that same account clears it if it has no preflight refusal recorded. Scope special-thread restart cleanup to old requests. Preserve any sign-in or readiness card created for the newly waiting lead. Keep historical notices.
- Derive the specific notice from creation of the persisted actionable request and deduplicate by the persisted card identity for that waiting start, account and machine. An initial wait recorded with a specific sign-in request gives the specific notice in place of the generic waiting notice. A wait that gains the blocker later adds one specific notice. Preserve the generic waiting and failed/uncertain-start notices for their existing cases, and avoid leaking pending request bookkeeping in public session records. An update request for an outdated machine service or an actionable tool-readiness blocker uses a fixed safe instruction and is emitted once per waiting start and distinct condition. Close an open readiness request when its blocker clears or the wait ends.

**Targeted checks:** `node --test viewer/test/assistant.test.js viewer/test/app-balancer.test.js viewer/test/app-hub.test.js`. Verify account and machine names reach one notice and one card across retries, dismissal and hub restart. Cover initial specific notice, later sign-in instruction, distinct account, fresh wait, legacy card, positive login poll after exit 2, successful preflight, pause or removal, resuming a previously paused signed-out account, fallback dispatch followed by failure, cancellation, opt-out, and automatic project-lead restart cleanup. Assert historical notices persist and private bookkeeping stays out of public records.

**Settings action check:** `npm --prefix viewer run test:browser -- app-settings.spec.js`. Exercise the link from a waiting lead’s card with a positive login poll and repeated exit 2. Verify navigation makes no sign-in request and the deliberate action starts the existing flow with the exact account and machine. Open Settings from the request, close it in the thread while the account and machine remain configured, and verify the action now reports it is unavailable and makes no machine login call. Cover the same closure before Start again in the API-key flow. Assert the notice distinguishes default accounts from different providers.

### 4. Update the guide

- Update the matching assistant and project lead guide entries and the guide index for the new action in Settings, the waiting start surviving reconnect, and how those differ from a failed or unconfirmed start. Refresh the affected `Source:` references and inspect rendered headings and index links.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A refresh can rotate a single-use token at the provider and lose its response before the replacement is written. | Start the exchange only with time reserved for the existing refresh and write-back. A lost response after remote rotation cannot be recovered from local state and can already happen on a dropped connection. `codex/preflight.sh:68–83,103–117`. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since prior round** — First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Settings can hide the sign-in action after an exit 2. | upheld | Link to the existing flow for the precise account and machine even when the poll says signed in. |
| Intent | major | A synchronous short preflight can stall the machine behind a background lock holder. | upheld | Make both machine paths asynchronous and retain the short callers’ deadline and contract. |
| Intent | major | An older service can interpret background preflight as legacy synchronous preflight. | upheld | Check support through lightweight readiness first and use a separate background endpoint. |
| Intent | major | Turning Project leads off during preflight can let the replacement proceed. | upheld | Recheck current admission before promotion and test a revocation during preflight. |
| Intent | minor | Lifetime deduplication hides a recurring blocker after it clears. | upheld | Keep one request per occurrence. Verified clearance or loss of eligibility ends the occurrence. |
| Mechanics | blocking | The selected account can still appear signed in and have no Settings action. | upheld | Same targeted Settings action and positive-poll fixture as the intent finding. |
| Mechanics | major | The synchronous short path can prevent background timeout and cleanup. | upheld | Test concurrent short and background checks for the same account. |
| Mechanics | major | A support check after an extended call is too late for legacy machines. | upheld | Check first and assert the old service receives no preflight. |
| Mechanics | major | A slow full status probe can consume every pre-launch check. | upheld | Use the lightweight readiness endpoint before launch. |
| Mechanics | major | An account paused or removed during preflight can still launch. | upheld | Recheck the chosen account against current settings before promotion. |
| Mechanics | minor | Restart cleanup can retract the new waiting lead’s request. | upheld | Preserve new requests and test automatic project-lead restart. |
| Mechanics | minor | Later events on the same thread can queue behind the retry’s lock. | upheld | Clarify handler and unrelated-thread responsiveness, and test same-thread serialization. |
| Mechanics | minor | A deadline can interrupt a refresh after the provider rotates its token. | accepted-risk | Reserve time for exchange and write-back. Record the remaining response-loss risk. |
| Mechanics | minor | Validation omitted the name-guard test selected for the affected areas. | upheld | Add its targeted command. |

### Round 2 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 1** — Account-specific Settings action and recurring requests. Lightweight readiness and version gating, asynchronous short preflight, and final admission. Restart cleanup, lock scope, and targeted coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Model revocation can throw before final admission and spend a project lead’s recovery attempt. | upheld | Classify model revocation as waiting, including when the resolver detects it during a setting change. |
| Intent | major | An assistant retry can launch after Personal assistant is turned off. | upheld | Check both special-lead settings at admission and preserve the queued messages for the stop path. |
| Intent | minor | The Settings action can outlive the request that opened it. | upheld | Check the exact card and live wait when the action is used. |
| Intent | minor | The fixture could confuse avoiding full-status probes with proving responsiveness during an overlapping probe. | upheld | Test that the retry skips full status after selection and separately exercise real machine concurrency. |
| Mechanics | major | A concurrent full-status probe can stall lightweight readiness and preflight cleanup. | upheld | Make those external probes asynchronous and test the real service with a probe held open. |
| Mechanics | major | A model disabled during preflight bypasses the proposed promotion check when resolution throws. | upheld | Check before resolution and classify revoked models detected by the resolver as waiting. |
| Mechanics | major | A waiting save can pin a previously unpinned lead to a provisional provider. | upheld | Persist the provider and CLI with launch promotion. |
| Mechanics | major | An unseeded named account can veto a sign-in instruction indefinitely as unknown. | upheld | Expose completed slot inventory to confirm missing isolated credentials without seeding the account. |
| Mechanics | minor | An obsolete request can still start login if only its account and machine are validated. | upheld | Validate the exact open card occurrence on POST. |

### Round 3 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 2** — Full-status probe scheduling and unseeded named-account evidence. Model revocation before and during resolution, final special-lead admission and provider pinning. Settings action tied to the live card, with corresponding coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | One timing-out probe can hide a healthy account and strand a wait. | upheld | Set a whole-snapshot deadline and retain completed observations. |
| Intent | major | A role tier changed during preflight can still start the old model. | upheld | Return to waiting when the current slot changes and verify the model at promotion. |
| Intent | minor | Start again can lose the request ID and bypass the request check. | upheld | Retain request identity on repeated starts from the same Settings action. |
| Intent | minor | Default account labels are shared across providers. | upheld | Include the provider in the card and notice. |
| Mechanics | major | The hub’s deadline can discard all account evidence from a slow status response. | upheld | Test that the hub receives ready and unknown observations in one bounded response. |
| Mechanics | major | Checking the old tier still allows the wrong tier at launch. | upheld | Match the resolved tier and model to current Settings at promotion. |
| Mechanics | major | A legacy machine without a selectable account never reaches the requirement to upgrade. | upheld | Run the lightweight check before selection on an accepted background retry. |
| Mechanics | major | The asynchronous stop task can be lost after an off setting is saved. | upheld | Settle already-disabled pending special leads locally on initialization and retry. |

## Prior Work

The parent's waiting and failed-start notices are the integration surface. Its verified build did not include the recovery behavior in this Spec.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-05 — Collin confirmed the idea. Mapped the earlier startup recovery findings against the current branch before drafting this Spec.

- 2026-12-05 — Paused after three review rounds. The current Spec includes the changes. Wait for Collin’s choice before running another round.
