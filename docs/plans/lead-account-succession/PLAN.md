---
slug: lead-account-succession
status: verifying
created: 2026-12-05
---

# Switch lead accounts before usage runs out

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly. | Cover the handoff and its recovery cases together. | user |
| 2 | Overlap with bb4dfa1a4674: Leave automatic resumption of unfinished actions to Automatic lead follow-through, which is planning saved requests, decisions, and PR work across lead recovery. (overlap card c3e95885-6572-4289-80e1-3eec543ea42c) | Keep the lead account handoff focused on supplying thread context and delivering messages. | user |
| 3 | Overlap with 8bab39972da9: Try to preserve the outgoing lead's model and reasoning effort on another eligible account. If necessary, select a successor using the lead model settings and provider ladder. The other thread investigates the reported downgrade in the existing in-place switch. (overlap card a82c893b-285e-46fa-8e81-1dbf4ad098d3) | Preserve the current setup where possible and use Collin's lead preferences when it cannot carry over. | user |
| 4 | Switch automatically when usage reaches the existing reserve and an eligible alternative account is available. Make the handoff between turns. | Keep work moving while Collin is away. | user |
| 5 | Use “Superseded” for the status of a lead that handed off to a successor. | Distinguish an account handoff from other agents finishing their work. | user |
| 6 | Prepare a successor at a turn boundary, then transfer authority and mark the old lead Superseded only after the new session is ready. | A missing account or failed launch should leave the existing lead and its queue available. | defaulted |
| 7 | Preserve live children and deliver their work to the current lead through the succession link. | The account can change while mapping, design, review, build, or verification is underway. | defaulted |
| 8 | Give the successor a handoff message with the current workflow step and a readable path to the conversation history. | The recent-message window used for restart can omit earlier decisions and visible assistant replies. | defaulted |
| 9 | Use the agreed desktop and phone v2 mockups. | Preserve the approved layout and show Superseded on previous lead nodes. | user |
| 10 | Use an idle machine preparation mode and a confirmed outgoing turn and card fence before promotion. | The ordinary launch and card paths can begin a turn or deliver cards independently of readiness. | review-round-1 |
| 11 | Check low usage when the lead has another turn to run. | Quiet threads can keep their current lead until a new turn is needed. | review-round-1 |
| 12 | Persist the handoff decision and reconcile activation or release after restart. | A committed hub cutover can outlive the machine request that applies it. | review-round-2 |
| 13 | Persist submit identity, terminal machine aborts, and pending fallback dispatch. Revalidate admission before promotion and recover through Restart if a promoted pane exits. | Finish or undo the recorded handoff even when either service restarts mid-request. | review-round-3 |
| 14 | Split durable lead message delivery into [Recover lead message delivery after a restart](#prerequisite). | Delivering queued messages safely is independently testable and supplies a receipt the account handoff uses. | user |
| 15 | Keep a hard limit that arrives during succession with that attempt and its retry path. | A parallel in-place switch would introduce a second recovery path for the same limit. | review-round-4 |
| 16 | Wait for the current lead to handle a build approval before handing off the account. | Keep the existing approval process and let succession run after the approved build starts or the approval is withdrawn. | user |
| 17 | Keep replacement startup and recovery in this account-switch feature. | Keep one separate prerequisite for durable message delivery. | user |
| 18 | Wait for Recover lead message delivery after a restart before continuing review. | Check handoff against the implemented delivery and recovery behavior. | user |
| 19 | Start with providers that support durable delivery in both directions (card ae68abe6-195f-4a09-8007-5b21e1abac1a). | Verify which lead received the work before releasing the queue. | user |
| 20 | Move candidate `993ee358e8d71fd4812ada451a18b129ea99f972` to build approval with CW1 and CW2 carried into verification (card 203e7450-b415-4e64-848e-c7ba0e630a6e). | The plan defines when to hold work and when the new lead can receive it. Build verification checks both behaviors. | user |

## Spec

### Prerequisite

**Durable lead message delivery** (thread `270b86cb6061`) landed on `main` in [PR #344](https://github.com/brilliantshine/wheelchair/pull/344) at `cee63a8aa`. Reuse the lead-input and succession contract in `viewer/app/API.md` under “Durable lead message delivery” and the receipt and completion reconciliation in `viewer/app/lead-input.js`. Reservations are scoped to the original session instance and pane generation. Claude, Codex, Antigravity, and Kimi Code can enroll on receipt-capable machines. Pi/OpenRouter and older machines can use legacy delivery, which can leave a lost acknowledgment unresolved.

### When to switch

Use **Settings → Usage and balancing → Leave for you (%)**. A current account with a measured, unexpired five-hour or weekly window triggers succession at or above `100 − leave` percent used. Count a measured window without a reset timestamp as effective. Ignore absent windows and those with a known reset at or before now. A spend-based account without these windows has no proactive trigger. Use the existing usage feeds and effective reset handling. The provider-wide **Keep for leads** forecast continues to apply through its existing placement rules. At the next safe turn boundary, attempt succession before delivering queued work to the lead. Require a nonempty, deliverable queue after normal filtering. A usage reading alone must not start a successor on a quiet thread, a thread waiting on Collin, or a finished thread with no new work. Recheck placement and usage before delivery, including when a new message arrives on an idle thread. If no successor is eligible, use the existing delivery or limit behavior. A current build approval takes priority over succession. The current lead handles its Start building press through the existing approval workflow. Do not prepare or promote a successor while the current approval is valid, including when it is Not Ready and the button is disabled, or the accepted build has yet to start. Resume succession eligibility after the build starts or the approval is withdrawn, replaced by an invalidating plan change, or otherwise invalidated. If the current account runs out while waiting on an approval, use existing limit handling.

```mermaid
flowchart TD
  Press[You press Start building while the lead account is low] --> Start[The current lead starts the build]
  Start --> Later[Switch on a later turn if usage is still low and work is queued]
```

### Handoff lifecycle

```mermaid
flowchart TD
  Reserve[Account reaches its usage reserve] --> Work[Wait for queued work between turns]
  Work --> Account{Another eligible account available?}
  Account -->|No| Current[Keep the current lead]
  Account -->|Yes| Ready{Replacement ready and outgoing work settled?}
  Ready -->|No| Current
  Ready -->|Yes| Promote[New lead takes over the same thread]
  Promote --> Agents[Agents links the superseded lead to its successor]
```

- Prepare a new lead session on the same thread and machine, with the existing branch, worktree, and member repositories. This applies to ordinary project-thread leads. Assistant and project-lead conversation sessions follow their existing placement paths. Automatic succession requires receipt support for both accounts on the thread's machine. Apply that filter to the current lead, alternative accounts, and gated recovery placement. This includes Claude, Codex, Antigravity, and Kimi Code on receipt-capable machines. Pi/OpenRouter and machines without the receipt protocol keep existing delivery and limit handling.
- Use the thread's coordination boundary to reserve one successor attempt. Check the predecessor's enrollment and admission, receipts, outstanding completion holds, and pending live Restart. Share the thread lock and admission checks with ordinary Restart and in-place account switching. A pending succession attempt, Restart, or in-place switch owns further replacement work until it settles. A manual Restart during preparation must retire that attempt and confirm cleanup before reserving another launch. Start at a confirmed idle boundary. A message accepted by the predecessor is settled only after its completion and limit effects apply, or the exact stopped pane is confirmed and its receipt records that no completion remains due. A conclusively unsent message can stay queued for the successor with its queue identity and order preserved. Pending, buffered, queued at the provider, or unknown submissions remain pinned to the original session. Neither a timeout nor an absent receipt proves a submission was unsent. Recheck the same conditions after the outgoing fence and before promotion.
- Start the candidate in machine idle mode, without an automatic role turn. After promotion, send one context-only first prompt with the role and handoff context. After machine readiness and activation, enroll the successor at its idle boundary before sending the first prompt. Use a stable submit ID and the enrolled delivery route to reconcile the exact prompt's receipt and outcome. If enrollment cannot settle within the initialization budget, keep the gate closed and use the same recovery notice. Gate all other input, terminal keys, and lead work until that exact turn completes successfully. Persist the initialization submit ID and a separate two-minute deadline before starting activation and enrollment, so that budget also covers enrollment. The same gate applies to a recovery launch after it reports idle readiness. A turn failure, interruption, hard limit, permission hold, or missed initialization deadline leads to the same recovery notice. Check the deadline after either service restarts, including when submission was accepted but there is no turn outcome. Build the initialization prompt with the connector's normal startup envelope, preserving the role-file path, session binding, and transcript detection fields. Add a dedicated initialization marker within that envelope. The only permitted tool use during initialization is reading the connector's required role rules. Load those rules and the supplied context, then finish without project work, card posts, board placement, or ordinary restart duties. Normal working-turn checks and applicable succession duties run when work is released. On explicit Restart, persist a pending working restart-context entry with a stable queue identity in the recovery record. Atomically release it exactly once ahead of ordinary work when opening the gate, even if the queue is otherwise empty. Resume its normal durable delivery after restart so recorded decisions can be reconciled.
- During initialization, route any permission hold or hard limit to this recovery path. Keep the session in place with ordinary input gated. A permission card offers the same stop-and-restart action instead of opening the terminal. Record a hard limit against the account. Recovery from an initialization limit uses successor placement, preferring the same model and effort on another eligible account and then using the lead ladder and model settings, including on another provider. Exclude the limited account while its limit holds. If no alternative is available, keep the queue and retry when placement changes or the limit resets. After reset, recovery may start a fresh gated session on the previously limited account if it is eligible. That recovery start is not an account succession. Do not launch an in-place switch during initialization.
- Recovery checks the exact session, submit ID and recovery state under the thread lock. Persist the stop decision before sending it, then keep the gate closed even if initialization succeeds late. The machine must record a terminal cancellation for the exact launch attempt before acknowledging the stop, even if no managed pane is registered. Use this same cancellation rule for prepared and recovery launches. Reject later arrivals for a cancelled attempt and stop any pane that comes up after cancellation before it can receive input. Retry or reconcile a pending stop after restart and confirm the old session stopped. Recheck thread admission under the lock before reserving or dispatching a recovery start. Archive and Freeze retire pending recovery. Archive terminally cancels unsettled gated launches on the machine, including those already dispatched but not registered, and confirms that their panes have stopped or cannot launch before removing the checkout. Keep the merged Archive and export guards for unresolved inputs and completion holds in force. Reuse the exact-attempt inspection and retirement lifecycle from the merged Restart implementation. Start at most one replacement. An ordinary Restart after a confirmed successor exit uses the same initialization gate, fresh initialization submit ID, and persisted startup deadline. A replacement that fails, gets stuck, or passes its deadline before the first prompt enters the same recovery path while retaining the queue. Restore its context and pending work; close the recovery notice only when the attempt settles or is replaced.
- Persist the attempt ID and a bounded startup deadline before dispatch. Let the startup lifecycle own reserved and dispatched gated starts until readiness, failure, cancellation, or expiry. Ordinary missing-pane cleanup and further Restart presses must leave an unsettled launch to that lifecycle, including before it appears in the machine session list. Use one 60-second end-to-end preparation budget, within which a machine stuck event can fail the attempt earlier. Dispatch launch and fence requests outside the hub thread lock so machine callbacks can take it independently. A stuck, failed, or expired candidate cannot promote. Reject late messages for retired attempt IDs. Keep retry eligibility on ordinary usage or account updates.
- Before promoting, use a machine-confirmed fence on the outgoing lead. Confirm the outgoing turn and submissions are settled, pause new outgoing work, and confirm the hub has ingested cards the machine accepted through that boundary. Keep a queued card eligible for normal delivery until acknowledged. If the fence cannot be confirmed within the attempt, abort and resume the predecessor. Arrange the handshake so card relay can acquire the hub thread lock while the fence is being confirmed.
- Once the idle candidate is ready and the fence is confirmed, reacquire the thread lock and revalidate the attempt, active lead, thread admission, candidate account eligibility, absence of a pending build approval, and presence of queued work after normal filtering. If the thread is archived, frozen, or stopped, the account is paused or otherwise ineligible, or all work has been taken back, abort. If the checks pass, atomically change the active lead, persist the predecessor link and finished state, and put the handoff context before any work queued for the successor. When a different provider takes over, subsequent starts use the active provider. Use the attempt ID for idempotent machine activation, fence release, and cleanup. The hub's durable decision is authoritative: after promotion, retry activating the successor and stopping the predecessor while keeping its fence closed. After abort, release the predecessor's fence, resume delivery, and retire the candidate. Recover incomplete activation or cleanup after a hub or machine restart from the same decision and attempt ID. The machine records abort as terminal for that attempt, even if release arrives before fence or cleanup before launch. A delayed request for an aborted attempt cannot prepare a candidate or fence the predecessor. If the machine confirms that a promoted candidate has exited, use ordinary lead recovery with the succession context preserved. Apply the same delivery dispositions before moving any submitted queue entry. Give the restarted lead the inherited assignments and reports in its restart context. Update the role instructions for this case so an interrupted successor keeps relevant reviewers, designers, and build agents and their reports instead of discarding the inherited work. A timeout alone does not prove that the pane exited. Accept idempotent relay retries of cards already ingested.
- If placement or startup fails, keep the old lead and its queue. Clean up failed candidates, release any handoff hold, and retry through normal scheduling when conditions change. Duplicate usage notifications, ready events and hub restarts must not create duplicate promotions or two leads processing work. An actual usage limit and an already pending handoff must resolve through one transition. Preserve regular limit handling where no succession is in progress.

- Record an actual limit on the predecessor even during preparation. The current succession attempt owns that limit and the queue remains held by the recorded limit if the attempt aborts. While that limit is unexpired, use the persisted blocked-handoff state as a succession trigger on the regular retry sweep and usage or account updates, even without a measured usage window. Check this trigger before the ordinary delivery hold. Resume on the predecessor at the recorded reset if an alternative is still unavailable. Use the same succession path on retry, without starting a second in-place switch for the same limit. An existing in-place switch started before succession takes precedence and keeps its current lifecycle. Limits outside succession still use the existing handling.

### Thread context and recovery

- Send the successor an explicit handoff context with the current workflow step, the existing plan slug and files where present, open cards and their answers, live children and their assignments, and the recent exchange. Give it access to an ordered readable thread history including user messages, visible lead replies, and card decisions outside the recent window. Use the existing transcript and card access boundaries. Long history can be read on demand.
- While a candidate is being prepared, accept new messages and card decisions into the recorded active lead's queue. Never choose a non-promoted candidate as the recipient. When the active identity changes, move the queue with the promotion write and continue routing arrivals to the recorded active lead. Preserve queued user input, card answers, and child messages and reports. Deliver each pending event once across the cutover in queue order. A running child keeps its session and original starter for attribution. Route through the current lead for children inherited through succession, including after a later ordinary restart of the successor. Apply the routing to pending and later child messages, results, failures, and quiet checks. Do not create a visual succession link for the ordinary restart.
- Give the current lead the matching authority to follow up on inherited children. An authorized revision request reopens a finished designer in the same way a request from the original starter does. An orderly handoff keeps relevant reviews, design sessions, and build work running.
- Automatic lead follow-through owns saving and automatically resuming unfinished actions such as opening a PR. Use its continuation behavior when available.

### Successor account and model

Prefer a different eligible account that can run the outgoing lead's provider, model, and reasoning effort. If no such account is available, use the lead's current model settings and provider ladder to choose an eligible successor account, including on a different provider. Exclude the outgoing account for a new account succession. After an initialization limit resets, the gated recovery rule may reuse the failed account without another succession edge. A handoff can proceed only when there is an eligible alternative.

### Agents

Show the succession links in order with the current lead on the right and earlier leads marked “Superseded.” Keep the current and most recent superseded lead discoverable together on a phone and let the user reach earlier leads. Keep the child tree and existing node details usable. Persist explicit succession links. Keep an ordinary restart of the current lead in the same account position in the displayed chain without drawing an account-handoff edge for that restart. Snapshot the IDs and display names of both endpoint accounts on each handoff edge. Historical labels use the names at handoff even if the accounts are renamed or removed. The current session shows its current account. An in-place account switch can change the account on a session before its next handoff without rewriting an earlier edge. When Restart uses another account, show the restarted session and its account in that same position without moving the earlier edge endpoint. If the restarted lead later switches accounts, connect that session to the next position and show the latest active lead at the right. A failed candidate cannot create a handoff edge.

### Mockups

| Path | Screen and state | Size |
|------|------------------|------|
| `artifacts/mockup-agents-desktop-v2.html` | Agents after two account switches | 1280 × 800 |
| `artifacts/mockup-agents-phone-v2.html` | Agents with the most recent handoff visible | 390 × 844 |

### Validation

- Run the merged durable-delivery and live Restart regressions: `node --test viewer/test/app-durable-lead-delivery.test.js viewer/test/app-durable-delivery-admission.test.js viewer/test/app-live-restart.test.js viewer/test/app-restart-queue.test.js`. Cover a pending live Restart, a buffered or unresolved predecessor receipt, and an accepted receipt with a completion or limit effect still pending. Confirm each holds succession and that confirmed unsent entries retain their queue order through promotion.

- Run `node --test viewer/test/app-switch.test.js viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-session-meta.test.js` for eligible placement, usage signals, turn boundaries, and recovery from a failed candidate. Add targeted succession coverage for waiting with an empty queue and switching before the next queued turn, same-model preference and ladder fallback, no candidate, Pi/OpenRouter excluded as either endpoint even when first in the provider ladder, an older machine without receipt support, duplicate notifications and readiness, a failed launch, and a second handoff.
- Run `node --test viewer/test/app-agents.test.js viewer/test/app-chat.test.js viewer/test/app-lead-messages.test.js viewer/test/app-handoff-restart.test.js` for graph projection, preserved history, live children, and compatibility with ordinary restart. Cover messages and reports arriving before, during, and after promotion. Cover take-back or account pause before promotion, receipt reconciliation during Restart after a promoted lead exits, inherited reviewer and designer work surviving that Restart, a pending or Not Ready build approval held through the existing workflow, and card actions arriving during candidate preparation.
- Run `npm --prefix viewer run test:browser -- test/app-views.spec.js` for Agents at desktop and phone sizes. Cover the connector, Superseded state, repeated handoffs with an ordinary restart or an in-place account switch in between, access to earlier agents, and existing tree interactions.
- Run `node --test machine/test/service.test.js machine/test/switch-http.test.js machine/test/name-guard.test.js` using the machine fixtures. Check idle readiness and first prompt order, stale candidate readiness after timeout and restart, lost submission acknowledgment after turn end, activation and fence-release recovery, an actual limit during an aborted attempt, and a pending outgoing card relay at the cutover.
- Check the initialization gate on interrupted or rate-limited turn end, permission hold, and startup expiry before the first prompt. Test a stale recovery click after success, a late successful completion after the stop decision is saved, and Archive before a pending replacement dispatch. Verify connector bootstrap keeps transcript binding and loads its role rules before the context-only turn completes. Cover cancellation and dead-session polling before pane registration, a stalled accepted initialization, cross-provider startup recovery after a hard limit, recovery on the only account after its reset, and Archive after start dispatch but before registration, and explicit Restart with a recorded decision and no other queued work. Restart the hub at gate release and check that the working restart entry is delivered once.
- Update the matching user-guide entries and index. Keep role instructions and API documentation aligned with the handoff context and Agents data contract.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| CW1 | Restart either service after the predecessor accepts a message or while its completion or limit is pending. The handoff waits for reconciliation. Accepted work stays with the original lead and confirmed unsent work reaches the successor once in order. | Review closeout |
| CW2 | Interrupt the handoff after promotion or during initialization. The queue stays held until the exact initialization turn succeeds or a safely retired attempt is replaced. Archive and manual Restart respect the same launch and delivery state. | Review closeout |

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since previous round:** First round. Whole Spec in scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Usage reserve is ambiguous. | Upheld | Named Leave for you (usage.js:46 and settings.js:2759) and specified effective windows. |
| Mechanics | Blocking | Standard readiness submits a role turn before emitting ready. | Upheld | Machine idle preparation and a first post-promotion role/context turn (service.js:1495–1504 and codex/machine.js:234). |
| Mechanics | Major | A stuck candidate can hold the lead queue. | Upheld | Bounded readiness and recovery deadline, with stale events fenced (service.js:1509–1520). |
| Mechanics | Major | Moving an unacknowledged queue head can repeat a user action. | Upheld | Require known delivery before starting and fence predecessor submissions (sessions.js:694–717 and service.js:1704–1720). |
| Mechanics | Major | Late relay can lose an accepted outgoing card. | Upheld | Require a card relay fence before promotion (service.js:2089–2115 and 3156–3167). |
| Mechanics | Major | A later ordinary restart can strand inherited child reports. | Upheld | Route inherited work to the current lead through restart without a new visual edge (threads.js:357–386 and sessions.js:606–620). |
| Mechanics | Major | Revision requests from a successor can leave designer state stale. | Upheld | Use current lead authority for follow-up (cards.js:395–408 and sessions.js:719–720). |
| Mechanics | Minor | Missing name-guard check. | Upheld | Added targeted command for the app and machine change (test-support/test-map.json:140–161). |
| Intent | Major | Low usage alone can move quiet threads unnecessarily. | Upheld | Check for deliverable work at the normal turn delivery boundary (sessions.js:669–678). |

### Round 2 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 1:** The trigger checks measured account windows and pending work. Placement uses idle preparation and a deadline. The outgoing machine confirms deliveries and cards before promotion. Inherited child routing survives later restart.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Blocking | A late duplicate acceptance can mark an already-ended turn busy. | Upheld | Reconcile using the receipt and associated turn state (service.js:1714 and sessions.js:725, 928). |
| Mechanics | Major | Startup could block readiness while holding the thread lock. | Upheld | Persist a predispatch deadline and launch outside the lock (hub.js:272 and service.js:1352–1355). |
| Mechanics | Major | A restart can strand activation or release. | Upheld | Reconcile idempotently from the persisted promotion or abort decision (service.js:1705–1713). |
| Mechanics | Major | A limit during an aborted attempt can miss existing fallback. | Upheld | Reapply unexpired limit handling on abort (sessions.js:867–887 and 1273–1280). |
| Mechanics | Minor | A measured window can have no reset timestamp. | Upheld | Count it as effective per usage.js:37–49 and codex/machine.js:10–20. |

### Round 3 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 2:** Reconcile late submit receipts with turn state. Bound launch from dispatch and let callbacks take the lock. Reconcile activation and fence release after restart, and reapply limit handling on abort. Clarify usage readings with no reset timestamp.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | A restart can lose submit ID or receipt before acknowledgment. | Upheld | Persist both ends of receipt reconciliation (sessions.js:694–715 and service.js:1700–1720). |
| Mechanics | Major | A delayed launch or fence can follow aborted cleanup. | Upheld | Record abort before applying cleanup, even when the request arrives first (service.js:975–984 and 2682–2695). |
| Mechanics | Major | A saved fallback switch can miss dispatch on hub restart. | Upheld | Reconcile the fallback intent from the abort record (sessions.js:875–882 and 983–996). |
| Mechanics | Major | Archive can win the lock before a promotion callback. | Upheld | Revalidate admission under the thread lock (hub.js:390 and threads.js:489–500). |
| Mechanics | Major | A promoted pane can exit before activation. | Upheld | A confirmed exit falls back to ordinary Restart with its queue and context (sessions.js:1197–1238 and threads.js:357–386). |

### Round 4 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 3:** A separate prerequisite owns durable lead message delivery. This plan uses its published disposition before moving queued work. The plan also specifies terminal aborts on the machine, revalidation after asynchronous preparation, recovery after candidate exit, and a durable hard-limit fallback dispatch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | An interrupted in-place fallback can remain running with no pane. | Upheld | Removed the second switch path for this limit. Retain the limit and retry succession or resume at reset (service.js:1078–1089). |
| Mechanics | Major | Take-back or account pause can invalidate a prepared replacement. | Upheld | Revalidate eligibility and queued work before promotion (routes.js:592–608 and sessions.js:743–758). |
| Mechanics | Major | Ordinary Restart can replay an accepted queue entry. | Upheld | Reconcile deliveries before moving entries from the lost successor (threads.js:363–386). |
| Mechanics | Major | Ordinary Restart can discard inherited assignments. | Upheld | Keep relevant live children and reports in associated restart context and role rules (lead.md:1181–1188, 1212–1219). |
| Mechanics | Major | Send now or terminal input can preempt the first prompt. | Upheld | Gate both until first-prompt acceptance (sessions.js:766–786 and routes.js:1266–1288). |

### Round 5 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 4:** Use one path for a hard limit during succession. Recheck eligibility and queued work before promoting. Use delivery receipts and preserve inherited assignments during successor restart. Gate terminal input and Send now until the first handoff prompt is accepted.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | A recorded hard limit can prevent the normal queue scan from retrying the switch. | Upheld | Scan persisted limit-owned attempts ahead of the hold, with or without measured windows (sessions.js:664–669 and 1286–1294). |
| Mechanics | Major | A lost first-prompt receipt can leave input gated or prompt twice. | Upheld | Apply durable delivery status and a stable submit ID to the first prompt (service.js:1692–1720). |
| Mechanics | Major | The new lead can discard a valid Start building press because it did not post the card. | Upheld | Inherit authority to act on a valid press while retaining the plan and Ready checks (threads.js:801–837 and lead.md:368–372, 1202–1209). |
| Mechanics | Minor | A plain restart can break the displayed chain. | Upheld | Keep the restart in its account position without a new handoff edge (agents.js:75–98). |

### Round 6 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 5:** Retry a recorded hard limit independently of the queue hold. Recover first-prompt acceptance using durable receipts. Preserve valid approvals and keep an ordinary restart in the same position in Agents.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | Unresolved first-prompt acceptance can disable input indefinitely. | Upheld | Make the initialization prompt context-only and offer fenced recovery of the gated successor (threads.js:296–305). |
| Mechanics | Major | A delivered but unapplied build approval can disappear on restart. | Upheld | Track the pending card decision separately from prompt delivery, and apply the recorded approval once (threads.js:819–837 and lead.md:521–532). Superseded by Decision 16, which holds succession during build approval. |
| Mechanics | Minor | A restart on a different account can change the apparent past handoff endpoint. | Upheld | Preserve the original account and endpoint, and display the restarted lead alongside it in the same position (threads.js:357–362 and agents.js:64–68). |

### Round 7 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 6:** Keep the current lead through build approval. Define safe recovery for an unresolved initialization prompt and preserve the account labels on earlier Agents links.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | The hold could exclude a valid Not Ready approval. | Upheld | Check validity independently of button state (thread.js:1901–1907 and threads.js:801–837). |
| Mechanics | Major | A stale recovery click can stop a newly active lead. | Upheld | Match the gated successor and initialization attempt under the thread lock before fencing it (hub.js:375–380 and sessions.js:1108–1120). |
| Mechanics | Major | Receipt acceptance alone misses a failed initialization turn. | Upheld | Keep the gate until successful turn completion or controlled recovery (sessions.js:898–908,994–996). |
| Mechanics | Major | The newest live session can receive a card answer before promotion. | Upheld | Route arrivals to the recorded active lead and move the queue on promotion (sessions.js:468–495 and threads.js:801–837). |
| Mechanics | Minor | In-place account changes can mislabel a historical edge. | Upheld | Capture each edge's account identities at handoff (sessions.js:805–807 and agents.js:64–68). |

### Round 8 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 7:** Keep Not Ready approvals with their author. Route new messages and card answers to the active lead during preparation. Require successful first-turn initialization and fence stale recovery actions. Preserve account identities per edge.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | Ordinary Restart could submit work before initialization. | Upheld | Apply the same initialization gate to the replacement with a fresh submit ID (threads.js:357–386 and sessions.js:766–786). |
| Mechanics | Major | A pending stop can race successful initialization. | Upheld | Persist the stop decision, retain the gate, and reconcile through restart (sessions.js:1108–1120 and service.js:1371–1381). |
| Mechanics | Major | A permission prompt can block initialization while the terminal is gated. | Upheld | Offer the same fenced recovery instead of ordinary terminal input (sessions.js:946–965 and thread.js:1999–2009). |
| Mechanics | Major | A hard limit could start a parallel in-place switch during initialization. | Upheld | Record the limit and route it through initialization recovery (sessions.js:867–882,918–923). |
| Mechanics | Minor | Deleted or renamed accounts can obscure earlier handoffs. | Upheld | Snapshot the display labels per historical endpoint (agents.js:64–68). |
| Mechanics | Minor | Validation missed interrupted and rate-limited turn ends. | Upheld | Add outcome and stale recovery action tests (pi/machine.js:186–188 and sessions.js:928–939). |

### Round 9 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 8:** Use one initialization gate for all replacement starts. Persist recovery before stopping. Route permission holds and limits through initialization recovery. Snapshot edge labels and exercise initialization outcomes in tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | Archive can win before dispatch of a pending recovery replacement. | Upheld | Revalidate admission under the thread lock before recovery start (threads.js:296–305,493–503). |
| Mechanics | Major | A recovery replacement can get stuck before the first prompt. | Upheld | Bound each replacement start and show the same recovery action (service.js:1509–1513 and sessions.js:946–956). |
| Mechanics | Major | Ordinary restart instructions can trigger work inside the initialization turn. | Upheld | Use a dedicated role marker and run postponed working-turn duties after the gate (lead.md:196–201,1181–1192). |
| Mechanics | Minor | Validation omits explicit gate and recovery-order cases. | Upheld | Added targeted initialization, permission, stale action, and late outcome checks. |

### Round 10 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 9:** Recheck admission before dispatching recovery starts. Apply the startup deadline and recovery action to replacement starts. Use a dedicated context-only role marker, and postpone normal restart and board placement duties until working input arrives. Test interrupted and rate-limited initialization and late recovery events.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | A no-tools startup can skip required connector role files or transcript binding. | Upheld | Preserve the normal connector startup envelope and permit the role-file read (codex/machine.js:181–188,234 and kimi/machine.js:189–193,366). |
| Mechanics | Major | Recovery stop can precede managed pane registration. | Upheld | Persist machine cancellation for the launch attempt before relying on the stop (service.js:975–984,1039–1052,1798–1804). |
| Mechanics | Major | Explicit Restart can leave a recorded decision waiting forever with an empty queue. | Upheld | Release a working restart-context turn after initialization even with no other work (threads.js:381–386 and lead.md:1181–1192). |

### Round 11 — 2026-12-05

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 10:** Keep connector bootstrap and transcript binding. Apply terminal cancellation to all gated launch attempts. Release an explicit working turn after Restart even when the queue is empty.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | Gate release can lose the only working Restart turn. | Upheld | Atomically release a durable work entry with gate completion (threads.js:381–386 and sessions.js:983–996). |
| Mechanics | Major | The ordinary missing-pane sweep can retire an in-flight start. | Upheld | Let the bounded startup state own reserved starts until settled (hub.js:130 and service.js:2398–2401). |
| Mechanics | Major | Accepted initialization without a turn result can stay gated forever. | Upheld | Persist an initialization deadline and use the same recovery notice (service.js:1509–1537 and sessions.js:946–956). |
| Mechanics | Major | Ordinary Restart placement can wait on the limited provider. | Upheld | Use the lead ladder for initialization hard-limit recovery (threads.js:357–362 and balancer.js:150–167). |

### Round 12 — 2026-12-06

**Lanes:** Intent gemini / gemini-4-neon. Mechanics gpt / gpt-6.2-sol. Cross-family yes.

**Changed since Round 11:** Release durable Restart work atomically with gate success. Keep the startup lifecycle in charge before pane registration. Bound initialization and use cross-provider recovery after an initialization limit.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | None | No findings. | — | — |
| Mechanics | Major | Excluding the outgoing account could keep recovery held after the only account refills. | Upheld | Allow gated Restart to reuse the account once it is again eligible (usage.js:417–427). |
| Mechanics | Major | Archive can miss a dispatched replacement whose pane is not registered. | Upheld | Archive cancels unsettled launch IDs and confirms pane cleanup before checkout removal (service.js:1039–1052,1863–1885). |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine support: idle candidate start, succession fence/release/activate/abort route, initialize-kind envelope, Archive cancellation of gated launches | `machine/`, `connectors/*/machine.js`, `codex/machine.js` | standard xhigh (gpt-6.1-terra), escalated from standard default after attempt 1 came back partial | wc-0c86c36989b9-worker-6 | machine service, switch-http, name-guard, lead-delivery tests; `bash machine/test/run.sh`; `bash codex/test/run.sh` | done |
| T2 | Agents succession chain (desktop and phone v2 mockups) | `viewer/app/agents.js`, `viewer/pages/agents.js`, agents rules in `viewer/pages/views.css`, Agents tests | standard (gpt-6.1-terra) | wc-0c86c36989b9-worker-2 | `app-agents.test.js`; `test:browser -- test/app-views.spec.js` | done |
| T3 | Succession policy: usage trigger, receipt capability, approval hold, successor choice | new `viewer/app/succession-policy.js`, additive `balancer.js`/`usage.js`, their tests | standard xhigh (gpt-6.1-terra), escalated from standard default after attempt 1 hit its fails-twice guardrail | wc-0c86c36989b9-worker-5 | succession-policy, balancer, usage, switch, session-meta tests | done |
| T4 | Route arrivals and inherited children to the recorded active lead | `lead-recipient.js`, `quiet.js`, `cards.js` routing, routing tests | standard (gpt-6.1-terra) | wc-0c86c36989b9-worker-4 | routing, lead-messages, handoff-restart, live-restart, restart-queue, quiet, designer tests | done |
| T5a1 | tricky: Succession engine part 1a — trigger, reservation, idle launch, ready handling, abort, duplicate and restart safety | `viewer/app/` hub modules except T2–T4 files; hub tests | heavy (gpt-6.2-sol), escalated after T5 and T5a attempts at Standard xhigh came back without the lifecycle | wc-0c86c36989b9-worker-9 | Spec validation bullets 1–2 plus new succession tests | done |
| T5a2 | tricky: Succession engine part 1b — fence, revalidation, limit ownership, Restart/switch coordination | `viewer/app/` hub modules except T2–T4 files; hub tests | heavy (gpt-6.2-sol) | wc-0c86c36989b9-worker-10 | Spec validation bullets 1–2 plus new succession tests | done |
| T5b | tricky: Succession engine part 2 — promotion write, activation, initialization prompt and gate, handoff context, promoted-lead exit recovery (owns CW1) | `viewer/app/` hub modules except T2–T4 files; hub tests | heavy (gpt-6.2-sol) | wc-0c86c36989b9-worker-11 | Spec validation bullets 1–3 plus new succession tests | done |
| T6 | tricky: Initialization gate recovery, permission/limit during init, gated Restart and recovery launches, Archive/Freeze coordination (owns CW2) | `viewer/app/` hub modules, `viewer/pages/thread.js` recovery action, hub tests | heavy (gpt-6.2-sol) | wc-0c86c36989b9-worker-12 | Spec validation bullet 6 plus live-restart and durable-delivery suites | done |
| T7 | Thread history command and decision times, plus role rules, chat context markers, API docs and guide answers (already landed on the branch) | `viewer/app/history.js`, `viewer/app/wc.js`, history action in `viewer/app/sessions.js`, `answered_at` lines in `threads.js`/`cards.js`, `history.before` in `succession.js`, `protocol/app/lead.md`, `connectors/hub-common.js`, `viewer/app/API.md`, `docs/guide/` answers | standard xhigh (gpt-6.1-terra), escalated from standard after attempt 2 came back with no history code | wc-0c86c36989b9-worker-15 | session-history, chat, lead-messages, handoff-restart, succession tests; whole viewer Node run | done |
| T8 | Remap existing docs/guide `Source:` line references by script after all code lands | `docs/guide/` (Source: lines only) | light (gpt-6-luna) | wc-0c86c36989b9-worker-16 | remap script summary; every changed reference quoted | done |
| R1 | Verification 1 remediation: historical account names on superseded positions; side-panel Current badge, "took over from" and Latest row; account line placement (REMEDIATION-1.md) | `viewer/app/agents.js` succession projection, `viewer/pages/agents.js` succession parts, `viewer/pages/views.css` succession rules, agents and views tests | standard (gpt-6.1-terra) | wc-0c86c36989b9-worker-17 | app-agents test; `test:browser -- test/app-views.spec.js` | done |
| R2 | Verification 2 remediation: re-point three guide Source references in agents-and-models.md:19 that R1 shifted (REMEDIATION-2.md) | `docs/guide/agents-and-models.md` line 19 | light (gpt-6-luna) | wc-0c86c36989b9-worker-18 | sed of the three cited lines; guide diff | done |
| R3a | Verification 3 remediation: card outcomes, side conversations and chat current lead go to the active lead, not a candidate; remote handoff context lists COMPLETION.md (REMEDIATION-3.md gaps 1, 7) | `cards.js` recipient lines, `asides.js:80`, `chat-cache.js:46`, `succession.js` planContext, `machine/service.js` validReadFile, routing and succession tests | standard (gpt-6.1-terra) | wc-0c86c36989b9-worker-19 | routing, succession, init, chat, lead-messages, aside/sudo/command tests; machine plan-file test | done |
| R3b | Verification 3 remediation: Agents current-lead identity by name (Restart button, side conversations, You label), current highlight, desktop child layout and compact phone cards (gaps 2, 3, 5, 6) | `viewer/pages/agents.js`, succession and tree rules in `viewer/pages/views.css`, views and agents tests | standard xhigh (gpt-6.1-terra), escalated after attempt 1 hit its fails-twice guardrail | wc-0c86c36989b9-worker-21 | app-agents test; `test:browser -- test/app-views.spec.js` | done |
| R3c | Verification 3 remediation: guide provider wording (gap 8) and script remap of guide Source lines after R3a/R3b | `docs/guide/` | light (gpt-6-luna) | wc-0c86c36989b9-worker-22 | remap script summary; guide diff | done |
| R4a | Verification 4 remediation: no card posts, session starts or git writes from a gated lead; all remaining lead-recipient picks skip candidates (credential outcomes, asides, routes, sessions); credential decline decision time; readable brief for promoted and gated recovery leads (REMEDIATION-4.md gaps 1, 2, 3, 7) | `cards.js` acceptCard gate, session-action and git-route gates, recipient lines in `private-secrets.js`/`asides.js`/`routes.js`/`sessions.js`, decline time, brief storage in `succession.js`, related tests | heavy (gpt-6.2-sol), escalated after attempt 2 (standard xhigh) hit its fails-twice guardrail | wc-0c86c36989b9-worker-27 | succession, history, chat, lead-messages, private, aside, agents tests; whole viewer Node run | done |
| R4b | Verification 4 remediation: saved account name in the superseded lead's panel, phone connector, child rows that never overlap across positions (gaps 4, 5, 8; gap 6 per the lead's option B) | `viewer/pages/agents.js` succession parts, succession rules in `viewer/pages/views.css`, `app-views.spec.js` succession tests | heavy (gpt-6.2-sol), escalated after attempt 2 (standard xhigh) hit its fails-twice guardrail | wc-0c86c36989b9-worker-28 | app-agents; `test:browser -- test/app-views.spec.js` | done |
| R4c | Diagnose and fix an intermittent second-handoff abort (`candidate no longer ready`) seen once in three integrated whole-suite runs | `viewer/test/app-lead-succession.test.js`; `succession.js`/`sessions.js` only if it is a product race | heavy (gpt-6.2-sol) | wc-0c86c36989b9-worker-29 | the file 20 times; the whole viewer suite 3 times | done |

## Log

- 2026-12-06 Collin paused review until Recover lead message delivery after a restart (thread `be08d1874a10`) lands. Resume review against the implemented delivery contract. The plan remains ready for review and no build approval has been posted.
- 2026-12-07 The original prerequisite thread was archived. Track Durable lead message delivery (thread `270b86cb6061`) and keep review paused until [PR #344](https://github.com/brilliantshine/wheelchair/pull/344) merges into `main`.
- 2026-12-07 PR #344 merged as `cee63a8aa`. Resumed review against the landed receipt and completion rules. Review identified a provider scope choice because Pi/OpenRouter uses legacy delivery.
- 2026-12-07 Collin chose to start with providers that support durable receipts. The remaining launch and delivery checks are listed in Check Once Built.
- Capped review candidate `993ee358e8d71fd4812ada451a18b129ea99f972`: automatic succession between receipt-capable accounts, same-thread context and queue, and linked leads in Agents. Carry CW1 and CW2 into build verification. Pending **Move to build** or **Pause here** decision (question card `203e7450-b415-4e64-848e-c7ba0e630a6e`).
- Build approval candidate `496029a27a5616982f87f9db322491f8865d4a80`, accepted for approval by the Move to build decision above. Scope and outcomes are unchanged from the capped candidate. CW1 and CW2 go to build verification. Ready check passed on the hub machine. The service answered on the app's version, Codex was installed and signed in, and Codex preflight passed.
- Approval card `c22e917f-3c8d-403a-b0bb-6e6a308cec2e` was posted for candidate `496029a27a5616982f87f9db322491f8865d4a80`.
- Build accepted: approval c22e917f-3c8d-403a-b0bb-6e6a308cec2e
- 2026-12-07 Sub-lead: decomposed into T1–T7. Waves: T1–T4 in parallel (disjoint), then T5, then T6, then T7. Hub/machine contract and active-lead/edge data contract fixed in the briefs. CW1 is task-owned by T5 and CW2 by T6; the sub-lead re-runs both on the integrated build.
- 2026-12-07 Lead answered the Restart scope question: gate promoted successors and their recovery launches, including an explicit Restart that replaces the active lead in an existing succession chain (identified by the current lead's succession lineage, including a prior ordinary Restart in the same slot, or an existing gated recovery record). That Restart releases exactly one working restart-context entry after initialization, even with an empty queue. Threads with no committed handoff and no gated recovery keep today's Restart; a Restart during pre-promotion preparation first confirms candidate retirement, then uses ordinary Restart.
- 2026-12-07 Lead settled approval hold and limit ownership: the engine passes a fresh approval assessment (latest relevant approval card and fresh PLAN status) into the policy on reservation and promotion, with no persistent invalidation marker; an open approval holds even when Not Ready; an answered start-building approval holds until implementing/verifying or a sub-lead build owner; retreat, replacement or withdrawal invalidates; unknown validity defers succession. `_succession.limit_owned` is `{limited_until}` when the attempt owns an actual limit, absent otherwise; the predecessor keeps its own `limited_until`.
- 2026-12-07 T3 attempt 1 (worker-3) came back blocked: its successor-choice test failed twice (same-model step routed through balancer.choose and picked Claude), approval invalidation unclear. Brief rewritten (approval assessment rules from the lead, `limit_owned` shape, same-provider step outside balancer.choose, fixture copied from an existing balancer test) and restarted fresh as worker-5 at effort xhigh (escalation step 1: effort).
- 2026-12-07 — Choice: T4, lead-recipient.js: legacy addressing is kept only on threads with no `active_lead` and no `succession_candidate`/`succession_failed` session; a `succession_failed` marker alone also switches to active-lead routing.
- 2026-12-07 — Choice: T4, quiet.js: a dead lead starter is replaced by `currentLiveLead(thread)` for the escalation; a live superseded starter (during the fence) keeps today's behaviour.
- 2026-12-07 — Choice: T4, tests: a self-contained hub fixture; brief tests 2 and 3 combined, test 5 relies on existing suites.
- 2026-12-07 — T4 accepted (band: scout): routing validation re-run by the sub-lead (75/75 and 32/32 pass). Follow-up moved to T5: `cards.js:413` clears a child's quiet card only for its original starter, so a message from the active lead to an inherited child should also reset it.
- 2026-12-07 — Choice: T3, succession-policy.js usageTrigger: when both windows exceed the reserve, the five-hour window is reported first.
- 2026-12-07 — Choice: T3, succession-policy.js shouldAttempt: takes the fresh approval assessment as the `assessment` option; with none it falls back to the pinned card with unknown plan status.
- 2026-12-07 — Choice: T3, succession-policy.js approvalHold: a newer pinned approval invalidates an older answered approval even when the older card is not marked `replaced`.
- 2026-12-07 — Choice (seen in diff, not reported): T3, shouldAttempt excludes package coordinator threads (`thread.package`) as not ordinary project-thread leads; same-provider successor reuses model and effort unchecked (same provider runs the same models).
- 2026-12-07 — T3 accepted (band: scout): sub-lead re-ran validation (149/149 pass). Two follow-ups moved to T5: approvalHold with no assessment must fail closed (defer) instead of releasing an accepted Start building, and an open pinned approval must hold for any plan status except the releasing/invalidating ones (today an unknown status such as `draft` releases it).
- 2026-12-07 T1 attempt 1 (worker) came back partial: first `initialize` input refused on Codex/Kimi/Antigravity because their lead-input boundary needs an already bound transcript; race, restart, archive and limit tests missing; capability withheld. Brief rewritten (reuse the existing unbound protected-submit boundary pattern for the first initialize input only, deterministic race tests, real service restart) and continued on the same branch as worker-6 at effort xhigh (escalation step 1: effort).
- 2026-12-07 — Choice: T2, pages/agents.js: phone navigation moves one adjacent pair per swipe or button press and keeps its position across refreshes in memory.
- 2026-12-07 — Choice: T2, pages/agents.js: historical account snapshots are the connector's title; boxes show the displayed session's current account; the badge reads "Superseded" and the time is on the status line.
- 2026-12-07 — Choice: T2, agents.js: `superseded_at` falls back to the next edge's `at`; pages re-render on a breakpoint change; phone moves position children into `.agents-succession-children`; the desktop grid is overridden for succession views.
- 2026-12-07 — Choice: T2, tests: one combined Node fixture for projection cases; synthetic touch events for swipe in both engines; restart/switch-between-handoffs covered in Node, with one static chain in the browser.
- 2026-12-07 — T2 accepted (band: scout): sub-lead re-ran `app-agents.test.js` (20/20) and the full `app-views.spec.js` (172 passed, 28 skipped). Screenshots match both v2 mockups' layout. The worker's root choice (active, else newest live lead) changed output for threads without handoffs; the sub-lead restored today's rule (newest non-candidate lead) in `agents.js` and its test, re-ran Agents Node and browser tests (pass).
- 2026-12-07 — Choice: T1, service.js: the fence also blocks compact, consultation and managed submit; keypad Enter and `C-j` count as submitting keys.
- 2026-12-07 — Choice: T1, service.js: release after abort answers 200 `{state:'aborted'}`; fence after `released` or `activated` answers 409 `succession attempt released`; activate requires `idle_start` and a matching `restart_attempt`.
- 2026-12-07 — Choice: T1, service.js: in-flight card relays are tracked by delivery id (`pendingCardRelays`); fence drains the spool in the background; records live in `lead-succession.json` (flat array, last 200 by creation order); the fence is keyed by session name.
- 2026-12-07 — Choice: T1, service.js: `ready` carries `restart_attempt` for any session that has one (additive); archive with `cancel_attempts` answers `{pending, pending_sessions}` before `beginArchive`; `startup_role_marker` comes from a second `firstMessage` call.
- 2026-12-07 — Choice: T1, lead-input.js: `initialize` is wrapped in the connector envelope for any enrolled lead; an unbound first-input boundary is used only for `initialize` on an unbound idle start; a completion that arrives before the unbound receipt is bound is staged until binding (`lead-input.js:1257-1266`).
- 2026-12-07 — T1 accepted (band: bigger-scout): the worker stopped on its fails-twice rule after a full run loaded an intermediate test; the sub-lead re-ran on the final commit `bash machine/test/run.sh` (1406 pass, 2 skipped, exit 0) and `bash codex/test/run.sh` (217 passed, exit 0). Scout notes carried to verification: test 5 does not isolate other-session cards; test 3 checks Kimi/Antigravity envelopes at connector level only; no test of the 200-record bound.
- 2026-12-07 T5 attempt 1 (worker-7) came back incomplete: only the two approval-policy fixes landed (merged, sub-lead re-ran the policy tests 11/11). The engine is split into T5a (trigger through ready-to-promote and abort) and T5b (promotion and after), run in sequence; T5a dispatched to worker-8 at effort xhigh (escalation step 1: effort, after the brief was rewritten smaller). The T5 row is replaced by T5a and T5b.
- 2026-12-07 T5a attempt 1 (worker-8, Standard xhigh) came back blocked with only the inherited-child quiet reset (merged; sub-lead re-ran routing, lead-messages and quiet tests, 48/48). T5a is split into T5a1 and T5a2 (sequential) and moved to the Heavy tier (escalation step 2: tier, effort was already xhigh). T5a1 dispatched to worker-9.
- 2026-12-07 — Choice: T5a (worker-8), cards.js: the quiet reset also applies when the sender is the current live lead and the child's starter is any lead of the thread.
- 2026-12-07 — Choice: T5a1, succession.js: keeps the normal start version check and needs the predecessor's recorded account before reading usage; recovers a lost ready event by exact inspection; an absent inspect after dispatch waits for the deadline.
- 2026-12-07 — Choice: T5a1, succession.js: abort is sent through the candidate (one machine record per thread and attempt) and the delivery hold clears only after inspection confirms retirement; the same failed account is retried for the same predecessor after 60 s.
- 2026-12-07 — Choice: T5a1, succession.js: approval assessment reads the live plan status and treats a ready sub-lead started by the approval's author after the approval as the build owner; creation time is the fallback when no answer time is stored.
- 2026-12-07 — Choice: T5a1, sessions.js/succession.js: reservation runs inside the delivery thread lock (machine status, enrollment and admission calls with 5 s timeouts); a package member re-enters with the coordinator lock; `retryQueues` now takes the coordinated lock and the 60 s `retryWaiting` pass checks every live lead with a queue.
- 2026-12-07 — Choice: T5a1, sessions.js/threads.js/hub.js/routes.js: card presses, dismissals, Send now, peer delivery and researcher results use the active-lead selector; `live-restart.latestRootLead` skips candidates and failed candidates.
- 2026-12-07 — T5a1 accepted (band: self, tricky; sub-lead read the whole diff): sub-lead re-ran the succession, durable-delivery, live-restart, restart-queue, switch, balancer, usage, session-meta, policy, agents, chat, lead-messages and handoff-restart suites (369/369 pass). The worker ran the whole viewer suite under the supervisor from the repo root (1975 pass); `npm --prefix viewer test` stalls in the unchanged `server-reset.test.js` because it spawns `viewer/server.js` relative to `viewer/` (check on main before the full run).
- 2026-12-07 — Choice: T5a2, succession.js: a persisted `fencing` phase; repeated card-drain checks ride the normal queue sweep; the fence pane generation must match the predecessor's enrolled admission; an exact running candidate is required.
- 2026-12-07 — Choice: T5a2, succession.js: the reserved account is rechecked on its own (fresh machine sign-in check), so a ranking change alone does not invalidate a ready candidate; an unexpired owned hard limit may retry the same alternative on the next sweep without the 60 s cooldown.
- 2026-12-07 — Choice: T5a2, succession.js: manual Restart during preparation uses a process-local cleanup claim so the sweep cannot release the hold between confirmed cleanup and Restart admission; the cancel decision is durable.
- 2026-12-07 — Choice: T5a2, routes.js: Settings account add/restore/edit/delete schedules the placement retry (`retryWaiting`).
- 2026-12-07 — Choice: T5a2, live-restart.js/threads.js: ordinary and live Restart refuse while a non-recovery in-place switch is pending; `latestRootLead` prefers `thread.active_lead`; a settled live Restart and an ordinary Restart set `thread.active_lead` to the replacement.
- 2026-12-07 — T5a2 accepted (band: self, tricky; sub-lead read the whole diff): sub-lead re-ran the succession, durable-delivery, live-restart, restart-queue, switch, balancer, usage, session-meta, policy, agents, chat, lead-messages, handoff-restart, peer and archive suites (392/392 pass). Worker's whole viewer run: 1993 pass with the existing `server-reset.test.js` cwd issue worked around.
- 2026-12-07 T5b dispatched to worker-11 on the Heavy tier.
- 2026-12-07 — Choice: T5b, succession.js: the fence pane generation persists through ready-to-promote; the final account guard and edge display names run inside the save's settings-lock callbacks; a new handoff starts only after post-promotion cleanup settles.
- 2026-12-07 — Choice: T5b, succession.js: handoff context uses plan-relative paths, the predecessor transcript for recent visible replies, and the queue id as the history cursor; on remote worktrees COMPLETION.md is not listed (the machine file API reads committed IDEA/PLAN/MAP only) and remote approval assessment defers when validity cannot be read.
- 2026-12-07 — Choice: T5b, succession.js: exit evidence is an exact stopped or retired inspection, or exact absence after confirmed registration; the recovery request persists until an ordinary Restart adopts a replacement.
- 2026-12-07 — Choice: T5b, threads.js: one restart state builder serves both prompts; private-secret codes are stripped from pinned copies too; the initialization entry never migrates with a restart queue; threads with handoffs keep unresolved entries pinned to ended leads on ordinary Restart.
- 2026-12-07 — Choice: T5b, lead-input.js: a finalizer answer of `absent` or non-permanent `no_effect` now stays unresolved instead of clearing the reservation (new machines always finalize to `unsent`, so this affects older machines only); quiet-reminder delivery is recorded in receipt settlement.
- 2026-12-07 — Choice: T5b, sessions.js: initialization stays on the durable queue for receipt reconciliation and is removed from public queue projections.
- 2026-12-07 — T5b accepted (band: self, tricky; sub-lead read the whole non-test diff): sub-lead re-ran the succession, durable-delivery, live-restart, restart-queue, switch, balancer, usage, session-meta, policy, agents, chat, lead-messages, handoff-restart, peer, archive and quiet suites (437/437 pass). Worker's supervised whole viewer run from the repo root: 2008 pass. CW1 task evidence in reports/T5b.md (accepted input with unapplied completion held across machine restart; pending/unknown kept; confirmed-unsent moved in order).
- 2026-12-07 T6 dispatched to worker-12 on the Heavy tier.
- 2026-12-07 — Choice: T6, succession.js: gated replacements live in a private `_gated_restart` record; the active session owns the gate and any held working entry; the "could not finish starting" notice is posted as exact retirement begins and the next attempt starts only from Stop and restart.
- 2026-12-07 — Choice: T6, succession.js/hub.js: the recovery notice is kept in step by `syncRecoveryNotice` on every thread save; a gated explicit live Restart reports through the existing live-Restart outcomes and stays asynchronous while it waits for stop confirmation and placement.
- 2026-12-07 — Choice: T6, succession.js: a lead is in a succession lineage when it is the active lead and was created at or after the last handoff edge's successor, or carries a gate or gated-restart record.
- 2026-12-07 — Choice: T6, lead-input.js: after exact retirement only the context-only initialization input and its hold are discarded; ordinary receipts stay pinned.
- 2026-12-07 — Choice: T6, sessions.js: a released working Restart entry has priority over another automatic handoff and later ordinary input queues behind it.
- 2026-12-07 — Choice: T6, hub.js: Freeze reconciliation starts after export persists the frozen thread; a package member's export returns while its coordinator lock is held; sweeps retry when the machine is unavailable.
- 2026-12-07 — T6 accepted (band: self, tricky; sub-lead read the non-test diff and the gated-restart functions): sub-lead re-ran succession, init, durable-delivery, live-restart, restart-queue, handoff-restart, switch, agents, chat, lead-messages, archive, quiet and permission suites (333/333 pass) and `app-needs.spec.js` (4/4). CW2 task evidence in reports/T6.md. Worker's whole viewer Node run from the repo root: 2023 pass.
- 2026-12-07 T7 dispatched to worker-13 (Standard).
- 2026-12-07 T7 attempt 1 (worker-13) came back partial: chat markers, lead role rules, part of API.md and the guide answers done; history command, decision-time ordering, rest of API.md and the Source remap not done because the worker waited on the card-decision ordering question. The lead answered (persist `answered_at` on new decisions; fall back to queued entry, sent record, then card creation for old cards; exclude Re-check and Talk about it). Brief rewritten with that rule and a script-driven Source remap; continued on the same branch as worker-14 at Standard (no escalation: the stop was an open question, not a failed attempt).
- 2026-12-07 T7 attempt 2 (worker-14) came back with no history code: it removed a tentative implementation because the history cursor was not settled. Brief rewritten with the cursor decided (opaque `<order_at>|<id>`, items sorted by that pair, handoff `history.before` built from the same cursor), the history builder placed in a new `viewer/app/history.js`, and exact `answered_at` lines; escalated to Standard xhigh on the same branch as worker-15. The Source: remap moved to new task T8 (Light, script-driven) to run after all code lands so line numbers are final.
- 2026-12-07 — Choice: T7, history.js: an invalid or nonpositive `limit` is 400 and larger limits are capped at 200; `before` must be a string `order_at|id` with both sides non-empty.
- 2026-12-07 — Choice: T7, history.js: legacy decisions are matched by translating card action names to their emitted phrases (`skip` → "skipped post-verification", fix/leave/keep-going and others); spilled sent records are searched before `thread.sent`, and a failed spill read counts as none.
- 2026-12-07 — Choice: T7, sessions.js: the history action refuses an explicit `thread` other than the caller's own with 403.
- 2026-12-07 — Choice: T7, app-session-history.test.js: loads a private copy of succession.js with the context builder exported.
- 2026-12-07 — Choice (sub-lead): T7, history.js: lead-chain membership from `item.session`, else `item.to`; id is `id || queue_id || submit_id || 'm:' + sha1(session|at|type|text)[0:16]`; handoff `history.before` matches by id, else the first item at or after the oldest recent message's time, else null. The `history.before` assertion and fixture in app-lead-succession.test.js were updated to this cursor.
- 2026-12-07 — Choice: T7 (earlier attempts), hub-common.js: a malformed succession payload is labelled "previous lead"; docs/guide adds separate handoff and startup-recovery questions.
- 2026-12-07 — T7 accepted (band: bigger-scout): scout found no blocking defect. Sub-lead re-ran session-history, chat, lead-messages, handoff-restart, succession and init suites (160/160). Integration fix by the sub-lead: a failed history read no longer fails the handoff context (`succession.js:345` catches to an empty history, so `history.before` is null). Noted, not fixed: the private-credential decline path (`private-secrets.js:549`) sets no `answered_at`, so those decisions fall back to creation time in history (minor; outside the brief's listed presses).
- 2026-12-07 T8 dispatched to worker-16 (Light) with a sub-lead-written remap script; dry run on the pre-T7 tree: 261 references checked, 127 to move, 5 flagged.
- 2026-12-07 — Choice: T8, docs/guide: the nine flagged citations were re-pointed to the line now stating the same fact (`balancer.js:200` usage.rank, `sessions.js:2464` notifyEnded, `agents.js:312` tree filter, `sessions.js:871-912` canDeliver range extended); the `lead.md:201` and `machine/API.md:10` citations stay on the same line because the cited line was edited in place.
- 2026-12-07 — T8 accepted (band: scout; checked mechanically instead of by a scout read): the sub-lead re-ran the remap dry run on the worker branch (107 checked, moved 0, flagged 0), confirmed the guide diff changes only Source: lines, and opened the re-pointed lines for the flagged citations.
- 2026-12-07 All tasks done. Integrated checks on 908d52d42: viewer Node 2033/2033, machine 1406 pass (2 skipped), codex 217/217, browser app-views + app-needs 176 passed. CW1 and CW2 re-run on the integrated build and recorded in COMPLETION.md. Sub-lead added router rows to viewer/AGENTS.md and machine/AGENTS.md. Status set to verifying; verification attempt 1 started.
- 2026-12-07 Verification attempt 1 (claude verifier, b8901ceb): FAIL with 2 gaps, both normal use (rare paths accepted: 0). Gap 1: superseded positions show the live account name instead of the saved handoff name. Gap 2: the Agents side panel is missing the mockup's Current badge, "took over from" and Latest row, and the account line sits in the wrong place on cards. Both share the Agents boundary, so they go to one remediation task, R1, on the builder's provider (gpt, Standard, brief sharpened with exact rules). The verifier's leftover debug screenshot note is folded into R1. CW1, CW2 and repo law passed.
- 2026-12-07 — Choice: R1, app-views.spec.js: screenshot writes are gated on `R1_SCREENSHOTS`; the test selects the current lead by clicking its `[data-session]` card, and on phone clicks back first.
- 2026-12-07 — Choice: R1, views.css: the side-panel badge gets its own `lead-badge` rules (with a `--green` fallback) instead of reusing the succession-card badge rules; the superseded badge uses class `past`, as in the mockup.
- 2026-12-07 — Choice: R1, pages/agents.js: the took-over row uses state `done` and sorts with activity rows by string time.
- 2026-12-07 — Choice: R1, app-agents.test.js: the existing fixture edge's `from_account` name changed from 'Original A' to 'Work A' so the rename and removal assertions test the saved name (not listed in the worker's report; found by the scout).
- 2026-12-07 — R1 accepted (band: scout): scout found both gaps fixed in both projection paths. Sub-lead re-ran app-agents (20/20) and app-views (172 passed, 28 skipped) and compared R1-desktop.png and R1-phone.png with the v2 mockups.
- 2026-12-07 Verification attempt 2 (claude verifier, 2bb0f9d99): both attempt-1 gaps confirmed fixed, and the Spec commands, CW1 and CW2 pass. FAIL with one new gap: R1 shifted `viewer/pages/agents.js` by four lines, leaving three guide Source references at agents-and-models.md:19 stale (repo law CONTRIBUTING.md:43). The sub-lead difflib-mapped every guide reference into the files R1 touched; only these three moved. Dispatched as R2 (Light, gpt, exact edits). Rare paths accepted: 0.
- 2026-12-07 R2 accepted (band: scout; a 2-line diff, checked mechanically): the guide diff changes exactly the three references 455→459, 490→494, 503→507 on agents-and-models.md:19; worker reported no choices.
- 2026-12-07 Verification attempt 3 start on 7e1d788c3: two `--not-provider gpt` verifier starts (verifier-3, verifier-4) both landed on GPT with no note; both were stopped before doing any work. Asked the lead whether to wait for Claude or accept a GPT verifier.
- 2026-12-07 Lead answer: make one more `--not-provider gpt` start and keep it whatever the placement. Verification attempt 3 (verifier-5, checking e878f73c9) was placed on GPT (gpt-6.2-sol) with no placement note, so the reason stays unconfirmed (presumably the hub's same-provider fallback). It is kept as attempt 3's verifier, with picker base 2bb0f9d99. The only product-file change since the Claude-verified attempt 2 is the guide reference fix.
- 2026-12-07 Verification attempt 3 (verifier-5, gpt-6.2-sol, e878f73c9): FAIL with 8 gaps; both earlier remediations confirmed. Judgment: gaps 1, 2, 3, 5, 6, 7 and 8 are normal use and go to remediation. Gap 4 (a Restart on another account changes the account shown at a position) is not a gap: the Spec requires that display, and the edge snapshot is never rewritten. Reasoning is in REMEDIATION-3.md. Rare paths accepted: 0. Dispatched R3a and R3b in parallel (disjoint boundaries, gpt Standard); R3c (guide) follows them.
- 2026-12-07 R3b attempt 1 (worker-20) stopped on its fails-twice guardrail. Its name-based identity fixes landed on the branch, but the desktop child layout put a card left of the tree, and the phone test waited for a toggle the fixture lacked. Brief rewritten with the mockup's exact geometry (the current lead's child row right-aligned under it and overflowing left, plus left padding computed in JS) and the test fixes. Continued on the same branch at Standard xhigh as worker-21.
- 2026-12-07 R3a accepted (band: scout; a 63-line diff, which the sub-lead read directly instead of sending it to a scout, recorded here as a deviation from the band rule). Command and sudo outcomes, aside replies and the chat current lead now use `currentLiveLead` and never a candidate; the machine allows reading COMPLETION.md, and remote handoff context lists it. The sub-lead re-ran routing, succession, init, chat, lead-messages, aside, sudo, command and machine plan-files tests: 239/239. Worker reported no choices; the diff shows none beyond the brief.
- 2026-12-07 — Choice (lead decision): R3b, Agents desktop: overlap between an earlier lead's children and the current lead's child row is resolved by moving the current subtree down, not accepted.
- 2026-12-07 — Choice: R3b, pages/agents.js and views.css: 8px clearance; overlap is checked only between earlier positions' children and the current subtree; 20px vertical offsets; connector at `calc(100% - 79px)`; compact phone child cards use 8px 10px padding, 4px gap and 6px margin.
- 2026-12-07 — Choice: R3b, app-views.spec.js: the side conversation is tested before it is removed from the screenshot fixture; the finished Mapper is revealed on desktop and left hidden on phone; the old toggle-back assertions were dropped; "You" is checked by text in the activity figure; the accent is checked against a computed colour.
- 2026-12-07 — R3b accepted (band: scout): scout confirmed every lead.session comparison is name-based, the layout is scoped to succession views and has no unbounded loop, and the tests cover the six items plus non-intersection and hit testing. The sub-lead ran app-agents (20/20) and the full app-views.spec (172 passed, 28 skipped) on the final code and compared R3b-desktop.png and R3b-phone.png with the v2 mockups.
- 2026-12-07 R3c dispatched to worker-22 (Light).
- 2026-12-07 R3c accepted (band: scout; guide-only diff checked mechanically): a remap dry run from e878f73c9 on the worker branch gave moved 0 and flagged 0; the sub-lead opened every moved reference against its old and new line and all state the same fact; the only non-Source change is the agreed line 55 sentence. Worker reported no choices. Integrated viewer Node suite after R3a, R3b and R3c: 2036/2036; machine plan-files and service: 185/185. Verification attempt 4 started.
- 2026-12-07 Verification attempt 4 (verifier-6, checking 4a30ebe0b, picker base e878f73c9): the `--not-provider gpt` start was again placed on GPT (gpt-6.2-sol) with no note. Kept under the lead's attempt-3 ruling (keep the hub's same-provider fallback and record it).
- 2026-12-07 Verification attempt 4 (verifier-6, GPT, 4a30ebe0b): FAIL with 8 gaps; CW1, CW2 and the Spec commands passed. All 8 are normal use (rare paths accepted: 0). Gap 2 repeats attempt 3's recipient fault at a site R3a's brief did not list, so R4a sweeps every remaining pick. For gaps 5 and 6 the lead chose option B: no layout rewrite; offsets applied across all positions so no cards overlap; the row and column difference from the desktop mockup recorded as a deviation in COMPLETION.md. R4a and R4b dispatched in parallel (disjoint boundaries, gpt Standard).
- 2026-12-07 — Choice (sub-lead): R4a, initialization gate: `wc.js git` goes straight to the machine (`machine/service.js` /v1/agent/git), not through a hub route, so a gated lead's git writes stay ungated. The gate covers card posts and session start/stop, which is where gap 1 showed work reaching others. Recorded in COMPLETION.md as a residual risk: the initialization prompt tells the lead to do no project work, but nothing enforces it for git.
- 2026-12-07 R4a attempt 1 (worker-23) not accepted (scout band). Three problems: credential-request and done cards bypassed the new gate through the hub's kind-specific intake; the outcome fallbacks still admitted failed candidates; and the routing test hand-moved the queue instead of running the real promote and abort, so removing the candidate filter would still pass. Brief rewritten with the hub-level gate, the fallback exclusion and real-flow tests; continued on the same branch at Standard xhigh as worker-25.
- 2026-12-07 R4b attempt 1 (worker-24) stopped on its fails-twice guardrail: the dense-fixture hit test failed, most likely because cards below the 800 px viewport make `elementFromPoint` return null, and a transient restart-panel regression broke live-Restart browser tests. Brief rewritten with the scroll-into-view fix, a restart-panel check and the remaining steps; continued on the same branch at Standard xhigh.
- 2026-12-07 R4a attempt 2 (worker-25, standard xhigh) stopped on its fails-twice guardrail: the real-promotion credential test failed with `predecessor delivery unsettled`, and the sub-lead found the hub-level gate pre-check had introduced a regression in app-post-verify test 10 (it passes on the feature branch and fails every run on the worker branch). Brief rewritten: narrow the pre-check to the private_secret and done kinds, diagnose the unsettled condition, and assert delivery order on submitted texts. Escalated to Heavy (effort was already xhigh).
- 2026-12-07 R4b attempt 2 (worker-26, standard xhigh) got the dense fixture and live-Restart tests passing, then stopped on its fails-twice guardrail. The standard fixture's bounds check failed by 4 px because the collision clearance grew from 8 to 28 px for every moved subtree. Brief rewritten (8 px, or 28 px only when the connector is routed) and escalated to Heavy.
- 2026-12-07 — Choice: R4a, hub.js: the gate pre-check runs only for `private_secret` (rechecked under the credential admission lock) and `done` (before the PR checks); other kinds are gated inside the locked card write, so ordinary cards see no new await. `done` now resolves the posting session before the special-thread check, so an unknown session gets a 404 slightly earlier.
- 2026-12-07 — Choice: R4a, recipients: upload admission (`routes.js:271`) and aside replies (`asides.js:56`) now pick the current live lead (last live non-candidate) instead of the first or last live lead; the `list` lead entry falls back to the last non-candidate, non-failed lead; credential notices prefer `currentLiveLead` when it is in the same-run pool. `sessions.js:1623` (take-back) is a queue lookup, not a recipient pick, and is left unchanged.
- 2026-12-07 — Choice: R4a, succession.js: promoted and gated recovery leads store their initialization context as `brief` (relocated to `brief_ref` by the existing brief storage); start and restart prompts are unchanged.
- 2026-12-07 — Finding: R4a diagnosis: a credential outcome queued on the predecessor carries a preassigned `submit_id`, so `hasUnresolvedDelivery` is true and a succession attempt in preparation aborts. The outcome is then delivered once to the predecessor before later user messages, and succession retries on the next deliverable turn. Accepted as safe Spec behaviour (no promotion with unsettled delivery).
- 2026-12-07 — Choice: R4a, tests: the copied machine fixture gives predecessor submits a turn id; the later user message is sent during preparation; submits are compared by first line to ignore the writing-style suffix; the real-flow credential tests exercise readiness and startup-abort (both end in abort because of the finding above), and the candidate filter is mutation-checked by the fallback test.
- 2026-12-07 — R4a accepted (band: bigger-scout): scout confirmed the gate coverage, card-intake ordering and brief storage. The sub-lead re-ran app-post-verify (twice, 0 fail) and the succession, history, chat, lead-messages, private, aside and agents suites (226/226). Worker's whole viewer run: 2048/2048.
- 2026-12-07 — Choice: R4b, pages/agents.js: desktop succession views always use the `agents-overlap-adjusted` spacing (20 px child rows and connector stubs) before offsets are measured; the computed `--agents-child-offset` stays 0 when nothing intersects. Content gets left padding for any card left of the tree origin. A subtree needs a routed connector when its drop line or rail would cross an earlier card; it then sits 28 px below the blockers, with the detour 4 px right of the rightmost blocker; otherwise the clearance is 8 px.
- 2026-12-07 — Choice: R4b, views.css: the phone connector stub height is set to 0, so the current lead's card joins the child rail directly. A superseded position with no saved account name shows no Account line.
- 2026-12-07 — Choice: R4b, app-views.spec.js: connector clearance is computed from the connector elements' computed geometry; the dense fixture is desktop-only and its screenshot is framed with Fit.
- 2026-12-07 — R4b accepted (band: scout): scout confirmed the collision logic is scoped to succession views, ordered left to right and bounded, with the restart panel untouched and the standard bounds limit unchanged. The sub-lead re-ran app-agents (20/20) and app-views.spec (174 passed, 30 skipped) and compared the three screenshots with the mockups.
- 2026-12-07 Integrated build after R4a and R4b: guide Source references remapped by the sub-lead with the script from 4a30ebe0b (19 moved, 0 flagged; only Source lines changed). Whole viewer suite: 2047/2048 on run 1 ("a second handoff appends a second edge…" aborted with `candidate no longer ready`), then 2048/2048 on runs 2 and 3. That would fail the full run about once in three, and it may be a product race, so R4c was started on Heavy (given the remediation history, before any verifier) to diagnose and fix it before verification attempt 5.
- 2026-12-07 — Choice: R4c, app-lead-succession.test.js: the fake machine now sets an idle-start pane to `starting`, with its lead-input status, at registration rather than after the launch reply, so a late reply can no longer overwrite `ready`. The restarted fixture reinstalls this. The second-handoff test waits for the pane whose `restart_attempt` matches the second attempt. The worker found a harness race, not a product race.
- 2026-12-07 — Choice (sub-lead): viewer/app/cards.js `resolveCard` and `retractCard` take one timestamp for `answered_at` and `resolved_at`/`retracted_at`. Separate clock reads could differ by 1 ms, which broke the history ordering test once under load. The three guide Source references below these lines were shifted by 2.
- 2026-12-07 — R4c accepted (band: scout, 26 lines; read by the sub-lead because it is test-only and the whole diff was shown above). The worker ran the file 20/20 and the whole suite 3 times. Integrated build at the timestamp fix: the whole viewer suite passed 2048/2048, 2048/2048, then 2047/2048. The one failure was `app-codex-missed-turn-end.test.js` "an unscoped older-Hub permission…" (409 machine service out of date). That test file and `ready.js` are unchanged since cee63a8aa, and it passed 5/5 alone, so it is treated as a load flake; the full run will check it against main if it recurs.
- 2026-12-07 Verification attempt 5 started on 1b1443b63 (verifier-7, placed on claude-opus-5-5 as requested by --not-provider gpt). Comparison commit cee63a8aa, picker base 4a30ebe0b; the brief names REMEDIATION-1..4 and the option-B layout ruling.
- 2026-12-08 Verification attempt 5: PASS on 1b1443b63 (verifier-7, claude), with no gaps and no rare paths. Full run on 077373617 (PLAN-only descendant): every suite exits 0 except viewer-browser. Its 6 failures are all confirmed on main at cee63a8aa (the clock-dependent app-accounts 'lead waiting line' tests, and the flaky project-board focus test, 2/40 at base). Recorded in COMPLETION.md.
