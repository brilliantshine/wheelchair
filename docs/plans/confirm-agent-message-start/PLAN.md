---
slug: confirm-agent-message-start
status: verifying
created: 2026-12-13
---

# Confirm agents start on delivered messages

**Idea:** [IDEA.md](IDEA.md). Current ownership and the parent review findings are in [MAP.md](MAP.md).

## Open Questions

None.

## Watch List

Empty. Items from the baseline are resolved in S2–S5.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan the full start check, safe retry and alerts using Thorough mode | Previously reviewed as one delivery behavior with coupled safety and recovery cases | user |
| 2 | Carry forward the split from the parent plan and build on the merged idle backstop | Parent Decisions 2, 8, 10 and 14 and S0/S2 at `5c2e59282` define the starting point. The final parent plan's rounds 1–3 record gaps to address. | adopted |
| 3 | Run the engineering pilot and save its result with the plan | Compare ownership before implementation and test the chosen design with one isolated follow-up | user |

| 4 | Use the historical coverage limit for Pi, older machines and initial submits without a usable log boundary | Preserve first delivery for those paths. A capable adapter still guards its keys, and losing evidence after an attempt never grants a resend. | defaulted |
| 5 | Extract one narrow start-check owner on the hub and one on the machine | Keep the attempt policy separate from general queue behavior, and the elapsed-time and evidence logic separate from the idle timer. Keep the connector-specific reading in the connectors. | adopted |
| 6 | Use the existing needs-card surface | It already supports a session reference and dismissal. Only the message, hold and dismissal consequence change. Skip a mockup for this copy-only change in the existing card. | defaulted |
| 7 | Check the screen before the initial watched send as well as retries | The inherited S0 rule covers every watched key. On supported paths, an agent with stray text in its input box now waits on the existing stuck-screen hold. | review-round-1 |
| 8 | Alert after 60 seconds without a valid answer about a reserved send, or after a final scan cannot confirm a start on a stopped agent | Keep the original message and allow late proof to settle it. A read-only status check cannot type under a hold. | review-round-1 |
| 9 | Keep ordinary delivery paused on an older hub while a watched send is unresolved | Use the existing queue gate as a compatibility fence and reject an attempt ID on the legacy route if it belongs to a watch. | review-round-2 |

## Spec

```mermaid
flowchart TD
  First["Check the input box before sending"]
  First -->|Unsafe before any key| Wait["Keep the message queued and show the stuck-screen card"]
  Wait -->|Screen clears and delivery is allowed| First
  First -->|Safe| Send["Send and check the agent's log"]
  Send -->|Start confirmed| Done["Mark the message picked up"]
  Send -->|Proven unstarted| Safe{"Can Wheelchair safely try again?"}
  Send -->|Delivery cannot be confirmed safely| Alert["Keep the message and alert the user and sender"]
  Safe -->|Yes| Retry["Try once more and check the log"]
  Safe -->|No| Alert
  Retry -->|Start confirmed| Done
  Retry -->|Still unresolved| Alert
  Alert -->|Late confirmation| Done
  Alert -->|User dismisses| Recheck["Check earlier log evidence and the current input box"]
  Recheck -->|Earlier start confirmed| Done
  Recheck -->|Safe to retry| Retry
  Recheck -->|Still unsafe| Alert
```

### S1. Scope and ownership

- Apply to ordinary queued submits to non-lead agents, including sub-leads and designers and agent messages or results that take this path. Keep the existing eligibility and ordering rules. Lead receipts, Send now, mid-turn submits, managed turns, restart context and consultation keep their current paths. In particular, the two ordinary delivery holds do not gate the user's Send now override.
- `viewer/app/message-start.js` owns durable attempt state, one settlement path for replies and events, and the retry and alert policy. `viewer/app/sessions.js` owns queue ordering, transaction and dispatch wiring, and the shared first-delivery and turn bookkeeping. `viewer/app/delivery-checks.js` keeps ownership of idle verdicts and the stuck-screen hold. Coordinate the two delivery cards where they meet.
- `machine/lib/message-start.js` owns persisted attempt replay, key intent, log evidence, accumulated non-working time and verdict recovery. `machine/service.js` owns authenticated routes, locks and current session fences, terminal operations, and submit and hook bookkeeping. Sample watches alongside the idle tracker before its idle-only early return. `machine/lib/activity.js` keeps its independent idle timer. Connectors interpret their own screen and transcript through their existing optional observations and evidence hooks, with narrow additions where these cannot distinguish an intact scan from unavailable evidence.

### S2. Dispatch, identity and versioning

- Use a separate versioned, hub-authenticated watched-submit operation and a read-only capability check. An older machine cannot interpret a watched request as legacy input. Use the legacy path for an initial submit only when the capability check establishes that the machine is older or the adapter lacks support, including Pi. A missing initial log boundary on a capable adapter permits one guarded first submit (S3), recorded as unverified. None of these paths can authorize a later retry of an ambiguous watched attempt. Preserve the existing legacy paths for an older hub. At upgrade, an entry with an existing legacy submit reservation or a saved `submit_id` with no matching watched chain continues through its existing legacy recovery path with the same ID and saved payload. Keep that entry on the legacy path until it settles, using the existing rules for known no-effect outcomes. Never convert an unresolved legacy entry into a watched attempt. Check for an existing watched chain before interpreting a `submit_id` as legacy.
- Before dispatch, the hub durably reserves the exact queue entry, session identity, chain ID and attempt ID. The first attempt ID also identifies the chain. Keep an immutable payload per attempt and its kind (initial, automatic retry, or user retry). The hub selects and sends the attempt's 60-second non-working window. A timeout, transport failure or unknown/malformed response retains the reservation for same-ID reconciliation. Use a separate authenticated, read-only status lookup for the exact session and attempt, including under holds. It returns the stored attempt state and verdicts, a positively known absent attempt, or unavailable. It never creates an attempt or sends keys. Only a positively known absent attempt can be redispatched using that ID, through a fresh ordinary-delivery admission check under the thread lock that honors all current holds, plus the existing machine fences and fresh screen checks. A delayed original request and its redispatch still contend on the same machine attempt identity.
- In the same save as reservation, set the existing non-lead `retain_queue` gate, with private ownership by this chain. Older hubs already honor it at the ordinary admission point. The current hub ignores only its own gate when admitting that chain's next authorized send. It checks all independent holds and keeps later ordinary work behind the chain. Clear the gate atomically with final settlement, or roll it back with a definitive no-key initial refusal under the stuck-screen hold. Leave any pre-existing or independently owned hold alone. Persist the original queue entry's initial attempt ID in its normal `submit_id` slot so the machine can reject that exact watched or retired ID on the legacy submit route before any key or managed-turn invalidation. Return a retryable conflict that preserves the entry, rather than a success that would dequeue it. Excluded paths with unrelated IDs keep their existing behavior. Only a validated affirmative capability response enables watched dispatch. Establish unsupported capability before reservation and typing. A lost probe response or a watched response from an unknown session does not grant legacy fallback.
- The machine validates the authenticated session, exact IDs and payload, and checks for a persisted attempt before readiness/screen checks. An identical replay returns current state without keys. Reject a reused ID with a different payload. Persist the expected pane and evidence boundary, exact text and pre-key intent before any key. A failure between intent and key completion keeps the attempt reconciliable as potentially typed. Persist a terminal verdict and its stable event identity before spooling it. Regenerate missing spool work on restart or retry and keep enough state to replay lost replies or events.
- Use a typed, validated reply for expected blocked or no-key outcomes. Include version, chain ID, attempt ID and reason. An HTTP or decoding error does not stand in for a blocked verdict. Post metadata-only verdicts through the existing ordered spool. The existing 2xx spool receipt advances the spool, including for a negative verdict. It never removes the durable evidence. A generic 2xx from an older hub can discard the transport copy while the stored verdict remains readable by the current hub. Until chain acknowledgement, retain the latest state of every attempt with the stable verdict identities needed for read-only reconciliation. A negative verdict cannot delay later positive proof in the ordered spool while awaiting retirement. After an atomic hub settlement, send a separate, authenticated, idempotent chain acknowledgement. The machine can then remove text and evidence coordinates, retaining sufficient session-scoped retired identity to deny delayed attempt requests. Keep pending acknowledgement work indexed through restarts and with an empty queue. Retain an unsettled message and the evidence needed to reconcile it across restart, pane replacement and ordinary session end. A stopped or replaced session identity cannot authorize a submit to a successor. On stop or detected session loss, reconcile pending watches read-only before cleaning up session or transcript access where possible. A final scan checks all saved attempt boundaries and treats an exact queued record without a correlated start as unconfirmed. Report matching late proof normally. When final proof is missing or unavailable, put the chain into the alert state with a stopped-agent reason, retain it for reconciliation and forbid further keys to that identity. On hub-observed loss, do not wait for a machine stop event. Schedule a read-only status check with a fresh evidence scan where possible. When the target is known stopped and the check finds no correlated start, including when it positively reports no attempt was recorded, show the stopped-agent alert and retain the original message. Do not attempt dispatch even if the status would otherwise permit it. If the machine cannot answer, apply the unresolved-lookup deadline with the stopped-agent reason.

### S3. Log proof, time and key safety

- Capture a bound transcript identity and boundary before keys, including an absent file where the connector can establish the expected identity. Classify the provider result as an exact start, exact provider admission still queued, an intact bounded scan with no match, or unavailable evidence. A match must identify this input after its boundary. Working indicators, generic log activity and a bare hook do not count. A correlated queued record suppresses retries while it is still pending. Recheck it through provider consumption or withdrawal. Apply start effects only on a correlated start, separate from provisional submission bookkeeping.
- While watching, sample on the injectable roughly 10-second cadence. Accumulate only sampled non-working intervals. Working time pauses the clock, and stale samples, unavailable screen observations and downtime do not grant elapsed time. A readable observation whose run field is absent counts as non-working. Test for matching evidence before expiring the window. An intact no-match scan at expiry permits consideration of the next attempt. If the boundary becomes unavailable, keep the chain and raise the failed-delivery alert when the machine cannot safely reconcile it. For an initial submit with no usable boundary at all, run the guarded keys once and use explicit unverified completion when the machine confirms the legacy submit succeeded. If key completion is ambiguous, retain the message and alert without granting a retry. Do not turn lack of evidence into evidence of absence.
- Check the entire chain before a new attempt, including after pane replacement, using the original scope and transcript identity for each bound attempt. A positive match wins. If any potentially typed attempt cannot be checked reliably, return a no-key outcome for the alert. A newly available transcript or new pane cannot clear ambiguity about an old one. Continue to accept late proof while an attempt or alert is held. A prior attempt known to have sent no Enter cannot count as started through that attempt, but a leftover draft still gates the next key.
- On a capable adapter validate session and pane generation, eligibility, working state and fresh positive composer focus immediately before each paste and Enter. Check again after saving intent and after the paste delay. Paste only when the composer is empty. Press Enter only when it holds the exact payload after trimming trailing whitespace. The collapsed-paste indicator grants Enter only immediately following this same invocation's paste into a positively empty composer on the same pane. Standalone Enter on a retry needs the exact draft. Prompt, modal, unknown focus, working screen, nonmatching draft and unreadable captures block the key. Do not translate the older Antigravity in-call re-paste or re-press loop to watched submits. Keep that loop on the original legacy path.

### S4. Settlement, retry and alerts

- Feed versioned replies and events into one settlement operation under the thread lock. Match exact session and chain identity and a known attempt ID. Preserve proof before considering a retry. Apply terminal proof from any attempt even with a lost reply, a still-reserved entry, an alert or a newly queued retry. Repeated verdicts change nothing. A negative verdict applies only to the current pending attempt and cannot override proof. A watched chain owns its place in ordinary delivery until settled, including when it has no ordinary queue entry left. Track the first unresolved dispatch or status-lookup failure durably and retry status checks on the queue retry tick. After 60 seconds of wall time without a valid status, show the failed-delivery alert and notify the sender once, retaining the reservation and continuing read-only reconciliation. This deadline is independent of the machine watch clock. A valid status ends the lookup-failure interval. For a known stopped target, a valid absent status still opens the stopped-agent alert as defined in S2. After the availability alert, a response proving the attempt absent cannot send on its own. User dismissal can admit a same-ID dispatch if the attempt is positively absent, and a new key-bearing attempt still requires the applicable attempt budget and proof checks. A blocked hold can delay a user-authorized send but cannot authorize it.
- Use the normal first-delivery effects once per original entry when the first potentially delivered submit is accepted or proven from a still-reserved state. This includes removing the original reservation from queue order, mirroring queues, one sent-history entry and any applicable peer, quiet, follow-through and designer reopening effects. A definitive no-key first refusal leaves the item in its queue position and settles that attempt as no-effect. Retire its ID through the S2 acknowledgement path. After the stuck-screen hold clears, the next admission reserves a fresh initial ID for the same queue item without consuming a retry. Keep provisional busy state attributable to the attempt. A later attempt changes only its own turn state. Apply normal begin-turn effects at most once for the actual run, and never revive a run already ended by a correlated hook. An unsure or refused attempt cannot end another turn or manufacture a turn-end report.
- An initial screen refusal before any key leaves the message in its original place and gives the existing stuck-screen hold the incident. A proven unstarted initial submit grants one automatic retry with a fresh attempt ID. Release only a provisional busy state owned by the unstarted attempt, so a matching draft can get Enter without pretending a turn completed. Preserve permission, quota, archive, handoff, readiness, other active turns and all independent holds. Late idle or Stop evidence from an earlier attempt cannot clear the new run or hold. Keep later ordinary messages behind the retry and preserve existing pinned queue priority.
- If the retry cannot safely send or expires, retain the original message, hold later ordinary delivery and show one system needs card on the recipient. If evidence is unavailable and safe reconciliation is impossible, alert without typing. Include the agent name, how to open it from Agents, and what dismissing the card will do. Reuse the existing needs surface. Give the failed chain priority over a redundant stuck-screen card and never lift an independent hold. An idle verdict can clear a stuck-screen hold it owns. It cannot authorize a retry of a failed chain.
- Record authenticated sender provenance on delivered agent messages and results. Notify that sender once per failed chain to leave the retained message with Wheelchair and avoid sending it again. For a stopped target, the notice and card explain that Wheelchair kept the message and can only check for a prior start. If a target stops after the original notice, update the card and send one deduplicated stopped-target update. Messages from the user or the app get only the user alert. Save sender-notice and alert state together with chain transitions, using stable IDs and the normal durable enqueue path. App-generated notices cannot generate reciprocal sender notices. If the sender has ended, retain the alert for the user and do not redirect the notice to a successor.
- A user's explicit dismissal of the current failed-chain card grants one further attempt to the same target. Read the persisted current card's `answered`, `resolved_by: 'user'` and `resolved_note: 'Dismissed'` fields on the retry tick, including after restart or upgrade even if an older hub saved them. Under the thread lock, atomically save the consumed card ID and pending retry authorization before dispatch. When status is unavailable, keep the authorization unbound while doing read-only reconciliation. If status proves the unresolved attempt absent, bind the authorization to its existing ID and recheck admission. If status shows that attempt was recorded and has reliably ended without a start, bind the same authorization to one new user attempt after the normal proof and admission checks. If the attempt is still watching, keep checking it. A confirmed start settles the chain and consumes the authorization without typing. Once bound, replays reuse the same authorization and ID. Ignore stale, replaced or already consumed cards and app resolution. If the target has stopped, consume the dismissal without dispatch and keep the retained record available for late proof. A read-only check is allowed under holds. Recheck all previous proof and the current screen before a key. If it cannot safely type or still cannot confirm delivery, re-open the alert. Leave the retained entry available for reconciliation if the target has ended, with no keys and clear card copy. A late match settles its own card, cancels a pending retry and releases its hold without typing again. Closing a card for a late match is not a user dismissal. Reservation replay, reconciliation and acknowledgement are scheduled even with an empty queue.

### S5. Projections, docs and validation

- Keep attempt records, sender attribution, private queue copies, log boundaries and cleanup state off public machine and hub session views, thread projections, chat/history/exports and mirrored queue entries. Preserve visibility of existing ordinary sent items and user-visible alerts. Test public session and thread views for visible and hidden messages.
- Update the viewer and machine routers, `machine/API.md`, connector contract documentation if an evidence hook changes, the affected guide page and `docs/guide/README.md`. Update `test-support/test-map.json` if needed for focused selection. Use isolated machine and viewer fixtures.
- Add machine tests in `machine/test/message-start.test.js` for persisted same-ID replay, crash before/after keys, verdict recovery, earlier proof across pane replacement and acknowledgement, unbound or replaced transcripts, exact drafts, collapsed-paste Enter, screen safety, watch timing, provider admission, stop-time scans, read-only status and spool receipt independent of acknowledgement. Run `bash machine/test/run.sh machine/test/message-start.test.js machine/test/idle-backstop.test.js machine/test/lead-input.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js machine/test/hook-timing-lookup.test.js`.
- Add hub tests in `viewer/test/app-message-start.test.js` for settlement before reply, late versus duplicate verdicts, retry budgets and holds, alert/card and sender deduplication, session end (including absent reservation), lost replies, holds applied after timeout, machine rollback with an unresolved reservation, older-hub legacy dispatch blocked before any second key, dismissal persisted by an older hub consumed exactly once after upgrade, a pre-upgrade legacy reservation retaining its original ID, mixed versions, ordinary delivery effects and privacy. Run `npm --prefix viewer test -- test/app-message-start.test.js test/app-idle-backstop.test.js test/app-durable-delivery-admission.test.js` and `npm --prefix viewer run test:browser -- test/app-send-now.spec.js` for the preserved override.
- Run the focused comparison and upload-source regressions selected by the test map for the shared service and session paths. Machine: `bash machine/test/run.sh machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/upload-source-integration.test.js`. Viewer: `npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js`.
- Use the existing needs-card interaction for the new alert. Check that its text, agent link and dismissal action render in that surface and take the intended recovery path.

### S6. Engineering pilot evaluation

Add a report-only Implementation Task after normal implementation is integrated. Start one fresh ordinary worker at that integrated revision. Give it the follow-up and the expected preserved behavior below, the scratch and report boundaries, and normal project instructions. Leave out the design notes and hints about ownership. Follow `protocol/app/engineering-pilot.md` for source-only discovery, isolated trial check commands, inspection and rerun, score finalization and incomplete-run handling. The only allowed branch deliverable is the task report. The build sub-lead records the finalized scores in `COMPLETION.md`. Trial changes stay in scratch.

## Engineering pilot

### Initial approach (estimate)

Extend the hub's ordinary delivery path in `viewer/app/sessions.js` and the existing backstop helper in `viewer/app/delivery-checks.js`. The hub would own the reservation and attempt chain, apply each outcome once, and coordinate the queue, existing turn-start effects, alerts and hold. Reuse `viewer/app/cards.js` and `viewer/app/threads.js` for sender attribution and card behavior, plus `viewer/app/machine-client.js` where outcomes cross the HTTP boundary. Keep private attempt state out of public session and thread views.

On the machine, extend `runSubmit` and the existing activity poll in `machine/service.js` to persist a watch before sending a key, read connector evidence against its saved starting point, and report the result through the existing event spool. Reuse the adapter observations and evidence hooks in `connectors/{codex,claude,agy,kimi}/machine.js` and the clock and activity seam in `machine/lib/activity.js`. Keep delivery policy on the hub and the actual decision that it is safe to press a key on the machine. Expect focused coverage in `machine/test/` and `viewer/test/`.

### Recommendation and adopted design

The comparison kept the estimate's division of responsibility between the hub, machine and connectors. It recommended small local extractions over keeping their durable state in the general delivery and idle files. The current delivery path has distinct first-delivery effects in `viewer/app/sessions.js:2406`–`:2506`; the idle tracker is deliberately process-local in `machine/lib/activity.js:6`–`:19`. Use two narrow owners as specified in S1 and an explicit version boundary so an older machine never misreads a watched attempt as ordinary input. Set the time budget by attempt kind at dispatch and pass it to the machine, which measures elapsed non-working time. The trial can then vary the retry window without altering the idle clock or repeating timing policy across callers.

Direct extension would add fewer files but couple the shared queue and idle paths to a durable per-message lifecycle. Extracting a shared subsystem for all terminal submits would also involve leads and managed turns, which have their own receipt and completion contracts. S1 adopts the local extraction. The comparison was source-based. Real CLI evidence and timing, mixed-version behavior and the trial remain to be checked.

### Follow-up request for the trial

Give an automatic retry 90 seconds of non-working time to show a start before raising the failed-delivery alert. The initial attempt and any attempt the user triggers by dismissing an alert keep their 60-second windows. Working time still does not count. An unsafe retry still alerts without sending a key or waiting for that window. A matching start within the longer window settles delivery once without an alert. Keep the existing idle backstop timing, Send now, and lead delivery behavior.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A hub downgraded during an unresolved watched send keeps that agent’s ordinary queue paused without the new alert until the hub is upgraded again. | The older hub honors the existing hold and lacks the watch protocol. Keeping the hold prevents an ambiguous send from being repeated. | review-round-3 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Let an older hub receive a watched verdict and record its delivery ID without applying it. Upgrade the hub again with no queued items. The hub finds the stored verdict through read-only status and settles it once, despite the earlier transport receipt. | review-round-2 |

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent (claude-opus-5-5), mechanics (gpt-6.2-sol), cross-family yes.

**Input:** `0cf77d6b3dd5052b65d7b79edde5fee471e7948a`. **Outcome:** unclean (four major and two minor findings upheld).

**Changed since:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | The initial screen check changes first delivery as well as retry | upheld | Decision 7 records the effect of the inherited S0 rule. S3 and S4 already specify it. |
| intent | minor | Add a way to discard an undelivered message | declined | S4 implements the approved retry and dismissal path. Discard would add a separate user action and disposition for retained work. |
| mechanics | major | Replaying a reservation under a newly applied hold can create its first effect | upheld | Separate read-only status lookup from admitted dispatch. |
| mechanics | major | Rollback or persistent machine failure can strand a reservation silently | upheld | Bound unresolved dispatch reconciliation and alert while retaining the reservation. |
| mechanics | major | A negative verdict at the spool head can block later proof | upheld | Separate receipt of a spool event from authorization to retire the chain. |
| mechanics | major | An agent that stops before consuming a queued message can leave the chain pending | upheld | Reconcile on stop or loss and alert if a final read-only scan cannot confirm the start. |
| mechanics | minor | Focused comparison and upload-source tests are missing | upheld | List the focused commands selected by the test map. |


### Round 2 — 2026-12-13

**Lanes:** intent (claude-opus-5-5), mechanics (gpt-6.2-sol), cross-family yes.

**Input:** `895bd4d3efe7e447fee90f58cedb0a6d650efc53`. **Outcome:** unclean (one major and three minor findings upheld).

**Changed since Round 1:** S2 separates read-only status, admitted dispatch and spool receipt from chain retirement, and defines reconciliation at stop or loss. S4 adds an alert deadline for unavailable status and retires no-effect initial attempts before redispatch. S5 adds focused checks. Compare Round 1 input `0cf77d6b3` with this round's input for the full change scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | The retry notice gives the wrong expectation when the target has stopped | upheld | S4 gives the stopped-target notice and card distinct copy and handles later stop. |
| intent | minor | Automatically send a positively absent attempt after an availability alert | declined | S4 gives the user the next decision once the alert is shown. Read-only status may still settle an earlier start. |
| mechanics | major | A stopped target with a positively absent attempt can strand its reservation | upheld | S2 treats a stopped target with no recorded attempt as a stopped-agent alert. |
| mechanics | minor | An older hub can replay an unresolved watched entry through legacy submit | upheld | Keep an ordinary queue hold an older hub already honors and reject watched IDs on the legacy machine route. |
| mechanics | minor | An older hub can discard the transport copy of a verdict and record its delivery ID | check-once-built | See Check Once Built 1. |
| mechanics | minor | The machine API contract selects another targeted test | upheld | Add the hook timing lookup check. |


### Round 3 — 2026-12-13

**Lanes:** intent (claude-opus-5-5), mechanics (gpt-6.2-sol), cross-family yes.

**Input:** `9eb76943944b97be6e9999e07d33bb99e6a42275`. **Outcome:** unclean (one major and one minor finding upheld, one rare path accepted).

**Changed since Round 2:** S2 and S4 settle hub-observed stopped targets, including positively absent attempts, and preserve the ordinary queue hold across a hub downgrade. S4 adds stopped-target notice copy. S5 and Check Once Built add the selected API regression and mixed-version verdict check. Compare last completed input `895bd4d3e` with this input for the full change scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Downgrade during an unresolved watch can leave ordinary delivery paused without the new alert | accepted-risk | The older hub honors the hold. The updated hub reconciles it when restored. |
| mechanics | major | An older hub can save a dismissal without updating the watched chain | upheld | Consume the persisted dismissal from the current card exactly once under the chain lock. |
| mechanics | minor | An upgrade can replace a legacy reservation with a fresh watched ID | upheld | Reconcile the existing entry through the legacy path using its existing ID. |


### Round 4 — 2026-12-13

**Lanes:** intent (claude-opus-5-5), mechanics (gpt-6.2-sol), cross-family yes.

**Input:** `720fdac2749b173e243ebcf5a2f9e5405a45ddfc`. **Outcome:** clean (one minor finding upheld and resolved).

**Changed since Round 3:** S2 keeps existing legacy attempts on their original path across an upgrade. S4 reads the user's saved dismissal and durably consumes it once, including after upgrade. S5 adds both regression cases. The downgrade limitation is in Accepted Risks. Compare this input with `9eb769439`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | minor | An availability dismissal can bind to a retry ID before its outcome is known | upheld | Save the dismissal immediately and bind its attempt ID only once status makes the safe path clear. |


## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

| T1 | Machine durable watch state and guarded keys (tricky) | machine/lib/message-start.js, machine/test/message-start-core.test.js | Standard, gpt-6.1-terra high | wc-879b5ca6f20a-worker-3 | Focused machine core fixtures | done |
| T2 | Hub durable chain, verdict and dismissal policy (tricky) | viewer/app/message-start.js, viewer/test/app-message-start-core.test.js | Standard, gpt-6.1-terra high | wc-879b5ca6f20a-worker-4 | Focused hub core fixtures | done |
| T3 | User guide and focused selection against integrated runtime (tricky) | docs/guide, test-support/test-map.json | Standard, gpt-6.1-terra | wc-879b5ca6f20a-worker-12 | Focused picker and source reference review | done |
| T4 | Report-only S6 evaluation after normal implementation integration (T1–T3, T5–T9, plus row 1 acceptance) | reports/T4.md on branch, trial in history-free scratch | Standard, gpt-6.1-terra | wc-879b5ca6f20a-worker-14 | Playbook discovery, isolated trial checks and sub-lead inspection/rerun | done |
| T5 | Connector-specific bounded watch evidence (tricky) | connectors, machine/test/message-start-evidence.test.js | Standard, gpt-6.1-terra high | wc-879b5ca6f20a-worker-6 | Connector evidence, contract and lead regressions | done |
| T6 | Machine service wiring from integrated T1 + T5 (tricky) | machine/service.js, machine/lib/message-start.js | Standard, gpt-6.1-terra high | wc-879b5ca6f20a-worker-9 | Syntax, machine core, connector evidence and idle regressions | done |
| T7 | Hub delivery wiring and projections after T2 (tricky) | viewer/app, viewer/test/app-message-start-core.test.js, viewer/AGENTS.md | sub-lead integration | wc-879b5ca6f20a-sub-lead-2 | Existing ordinary delivery, lead, Send now and comparison regressions | done |
| T8 | Hub integration coverage after T6 + T7 (tricky) | viewer/test/app-message-start.test.js, viewer/test/app-message-start.spec.js | sub-lead and Standard, gpt-6.1-terra high | wc-879b5ca6f20a-worker-13 | S5 hub commands, new needs interaction and existing override | done |
| T9 | Machine route fixtures and API/router after T6 (tricky) | machine/test/message-start.test.js, machine/AGENTS.md, machine/API.md | Standard, gpt-6.1-terra | wc-879b5ca6f20a-worker-11 | All approved S5 machine checks | done |
| T10 | Reopen a dismissed alert while evidence stays unavailable (tricky) | viewer/app/message-start.js, viewer/test/app-message-start-core.test.js | Standard, gpt-6.1-terra | wc-879b5ca6f20a-worker-15 | Core, hub integration and needs browser checks | done |
| T11 | Advertise older-machine capability explicitly in seven regression fixtures (tricky) | viewer/test/app-{codex-stop,compaction,hub,kimi-hub,lead-succession-routing,restart-routing,switch}.test.js | Standard, gpt-6.1-terra | wc-879b5ca6f20a-worker-16 | Seven failing picker files and focused hub watch fixtures | done |
| T12 | Preserve legacy idle polling and stop outside watched sessions (tricky) | machine/service.js | Standard, gpt-6.1-terra | wc-879b5ca6f20a-worker-17 | Antigravity, Kimi, Pi, watch transport and idle fixtures | done |
| T13 | Scope staged-clear fixture to its expected event route (tricky) | machine/test/service.test.js | Light, gpt-6-luna | wc-879b5ca6f20a-worker-18 | Machine service fixture and watched submit check | done |

## Log

- 2026-12-13. Build based on approved commit `627994e92c79da0efa9fa33df21684247eae0bb7`, card `548eb1a3-69bb-49ac-aa42-605888f0e2db`. The sub-lead owns integrated Check Once Built row 1, including the downgraded hub receipt and re-upgraded empty-queue settlement.

- 2026-12-13. Ready check: hub session listing and machine health responded, fresh Claude and Codex review sessions passed the version gate, and Codex preflight passed. No planning assignment remains live. The app runs the live check again on Start building.

- 2026-12-13. First T1 and T2 lanes filed blocked reports without implementation. Reassigning the same two IDs to narrow core tasks and separating connector, runtime wiring and regression boundaries. Only the report commits `570c5320a` and `b1429d905` were present, and neither was integrated.

- 2026-12-13. T5 first attempt stopped before code after the name guard hit two existing Gemini settings lines. Reproduced the same named test and errors at comparison commit `a9281d383c12ca4551baeaab617b7f914c51031a`. The required integrated command stays in S5. Reassigning the connector-only gate at higher effort.
- 2026-12-13 — T1 accepted (band: self): core commit `73f04be3c4fe75e7985bf3dfc9cd33cfdee8e72e` with six independently rerun core checks. The explicit pre-key refusal marker, post-save Enter guard, evidence binding and run scope remain required in T6 before integration acceptance.
- 2026-12-13 — Choice: T1, machine watch state: injected service locking and whole-record persistence, stale samples held to twice the cadence, standalone exact draft versus immediate collapsed paste, durable intent recovery, and normalized evidence and spool adapters.
- 2026-12-13 — Choice: T1, core tests: six fake-driven cases exercise replay, proof, timing, key fencing, stop and ambiguity.
- 2026-12-13 — T2 accepted (band: self): core commit `f9ff82dbed451910fa987d6a92b1da0c8298b11f` with six independently rerun core checks. T7 owns actual callback wiring and repeated dismissal/reopen behavior after a blocked retry.
- 2026-12-13 — Choice: T2, hub chain state: one private chain and owned gate per target, explicit no-key refusal flag, deduplicated negatives with proof precedence, saved dispatch phase and explicit integration callbacks.
- 2026-12-13 — Choice: T2, core tests: six in-memory fixture cases with targeted mutation checks.
- 2026-12-13 — T5 accepted (band: self): `a55fd6374` reran with 35 passing connector, evidence and lead checks. T6 must persist original scope and any returned binding, and pass that scope, boundary, text and pane to the connector evidence pair.
- 2026-12-13 — Choice: T5, evidence and fixtures: bounded complete UTF-8 JSONL scans with a 16 MiB cap, original-file and prefix integrity, separate watch methods, strict Claude absent resolution, Kimi metadata guard and common fixtures per capable adapter.

- 2026-12-13. T6 and T7 first runtime lanes delivered useful core corrections but stopped before wiring. Integrated their partial commits as `76fbd626d`, `b6ccb7ece` and `da06421b5` after reading the source and reports. Splitting machine runtime from route fixtures and docs. The sub-lead takes the hub callback integration directly.
- 2026-12-13 — T6 accepted (band: self): integrated the runnable service transport from `4958a00b6674583b2830c0851a92a4da02a84c08`, added strict unavailable ledger errors, narrow saved evidence scope, 10-second sampling, exact Enter/idle bookkeeping and final fatal scan. Re-ran machine core, connector evidence and idle regressions with 38 passing checks. Task T9 owns the route fixture and approved machine commands.
- 2026-12-13 — Choice: T6, service integration: separate private per-instance ledger survives session records, machine-authenticated route preserves the difference between an unknown session and an unsupported legacy route, and scoped terminal/spool integration shares existing locks and clock-independent backstop.
- 2026-12-13 — T7 accepted (band: self): connected durable hub reservation and read-only reconciliation to live queue and event admission, shared first-delivery effects and kept the machine submit outside the thread lock after saved intent. Hub core, idle and durable-admission checks passed 55 tests. Task T8 owns protocol fixtures, the existing needs interaction and preserved-path regressions.
- 2026-12-13 — Choice: T7, transaction and views: the submit dispatch finishes under a fresh thread lock, status remains a read-only machine operation under ordinary holds, and provisional busy state is separate from proof-based turn start. Keep unresolved ended rows from compaction and strip attempt state and provenance from public session/queue views.
- 2026-12-13. Check Once Built row 1 first integrated pass at `e6049c8cc91c3092914d88583c2cf72e04cc84e6`: the actual approved-base hub returned generic HTTP 202 for the machine's verdict and kept the compatibility gate with an empty queue. The integrated hub restored on the same state queried durable status despite the recorded delivery ID, settled once and released the gate. The same verdict redelivery caused no new turn, sent record, alert or Enter.
- 2026-12-13 — T3 accepted (band: self): `f5f2a7a3e9e97b4a5bfcb41a3d08395167c228dc` passed the picker and whitespace checks and added accurate user guide coverage. The sub-lead will remap any further shifted citation lines on the integrated tip.
- 2026-12-13 — Choice: T3, test map: explicitly include the new owner and integration fixtures alongside existing comparison and upload selections.
- 2026-12-13. T8 and T9 partial fixtures were recovered from `c34a1de0f` and `49fcffd8e`. Continuing route assertions on a genuinely empty Claude composer. Reassigning the existing needs surface to a fresh narrow UI lane while the sub-lead takes additional hub and machine checks.
- 2026-12-13 — T9 accepted (band: self): reproduced the fixture's false refusal on the literal Claude draft “Try anything,” then seeded an empty composer and reran. Route/recovery/spool and existing machine tests passed except the independently reproduced name-guard baseline. The selected comparison/upload group passed 26 checks.
- 2026-12-13 — Choice: T9, machine route fixtures: run a loopback service with an isolated Claude transcript, simulated terminal and HTTP receipt, keeping the observed verdict through generic receipt and status independently of acknowledgement.
- 2026-12-13. T8 continued with integrated fixtures for proof recovery after old delivery receipt, privacy, held retry, deduplicated sender/stopped notices, rollback and saved dismissals, and pre-upgrade legacy IDs. Five hub fixture tests passed. Narrow fresh UI lane dispatched for the existing needs interaction.
- 2026-12-13 — T8 accepted (band: self): `b6817d04e7fe757b42ebe4032e9302b27e7aa74e` reproduced the browser needs card, agent terminal link, dismissal and stored pre-binding recovery authorization in Chromium. Integrated hub Node suites and the existing Send now browser suite passed (52 Node, 12 browser, and 42 comparison tests).
- 2026-12-13 — Choice: T8, browser check: use an unavailable verdict on a seeded normal worker so the durable dismissal handoff is observable before retry binding.
- 2026-12-13. Re-ran Check Once Built row 1 after service/UI fixture integration at `dafe3c786bf94cc35de9246efde519991f17af31` with the real older hub and the isolated patched service. The empty queue and original gate survived HTTP 202, the event file went away, and durable status settled despite the old delivery ID with one sent item and one Enter in total.
- 2026-12-13 — T4 accepted (band: self): report-only commit `8d44e4090` from integrated base `1931bd21346de3b62f12e505f999266fb105418e`. Inspected the scratch patch and discovery note, independently reran 25 changed-behavior and 66 preservation checks, confirmed only the task report changed on the branch.
- 2026-12-13 — Choice: T4, isolated experiment: select the automatic window once at attempt creation, use a fake clock in scratch and supply the clean export SHA through a fixture-only Git shim for regression checks.

- 2026-12-13. Verification 1 on `fbfa4dbee61624894bc4227ce123dde12072e10b` reproduced Check Once Built row 1 and passed the required checks except the confirmed name-guard baseline. The verifier found one must-fix gap in reopening a dismissed card when evidence remains unavailable. See REMEDIATION-1.md.
- 2026-12-13 — T10 accepted (band: self): `9f3cac00efbb781f52ca6f346dec6a7cfa07000c` and sub-lead integration reopen one card while status remains unavailable, preserve authorization and keep it visible through independent holds. The replacement closes on a legitimately admitted retry with its own resolution note, or closes as confirmed on proof. Sixteen Node checks and the existing needs browser interaction passed after integration.
- 2026-12-13 — Choice: T10, focused fixtures: exercise both explicit unavailable and the existing wall-time lookup deadline, deduplicated notice, late proof and held retry admission.

- 2026-12-13. Verification 2 on `7913e2131e515093929ebbb51e797b9835203a2a` confirmed the original alert fix and Check Once Built row 1. Newly focused picker coverage found a separate must-fix regression group in seven legacy-machine fixture files. See REMEDIATION-2.md.
- 2026-12-13 — T11 accepted (band: self): `ba8d658101bb043ca374122d366d0a6fbf73738f` gives the seven legacy test doubles a definite unsupported versioned route. All 311 legacy fixture checks and all 16 focused hub watch checks passed independently. The runtime still withholds both watched and legacy submit for malformed capability and unresolved transport.
- 2026-12-13 — Choice: T11, seven test stubs: match the full GET route before existing mock handlers, preserving each scenario's original legacy submit behavior and assertions.

- 2026-12-13. Verification 3 passed at `e3fc457fb6ce063df7330330738ac4d50b3f710d`. Its full run exposed unnecessary machine watch work on unwatched idle and stop paths, plus two isolated UI timing failures to re-run. See REMEDIATION-3.md for the exact failed commit, commands and errors.
- 2026-12-13 — T12 accepted (band: self): `d4233dc5cccd8b7d3600e93b8dbdf192a3ca0683` limits terminal polling and stop scans to current indexed watch identities. All 96 affected legacy idle/stop and active-watch tests passed independently.
- 2026-12-13 — Choice: T12, lifecycle: shared exact instance predicate, one lazy tmux snapshot per active sampling pass, and optional options access for existing prototype-based fixtures.

- 2026-12-13. Verification 4 passed at `fcac62ddc6ba7d27eaaed5feadf606ff73c5547b`, including both timed retries. Full rerun cleared the previous gaps and reproduced the Chromium model-picker failure on the comparison commit. A new staged-clear fixture error remains open because the exact comparison reruns passed. See REMEDIATION-4.md.
- 2026-12-13 — T13 accepted (band: self): `20e615424aee4cf6edc42ce637e50de80e2f6f82` scopes the staged-clear receiver to the real event method and route. Independently passed the 245-test machine fixture file, two watched route checks and the final isolated fixture probe. The added GET is bounded and within the fixture cleanup boundary.
- 2026-12-13 — Choice: T13, fixture validation: exercise a bodyless unrelated GET and confirm it gets 404 before JSON parsing or recording an event.
