---
slug: restart-live-lead
status: ready-for-review
created: 2026-12-06
---

# Restart a live lead from Agents

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

### Split automatic build approval recovery?

Ship the Agents restart, thread continuity and waiting-agent answers here. Either keep automatic recovery of incomplete build approvals and its ordered scope ledger here, or move them to a follow-up that builds on live restart.

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Put the live restart control on Agents. | Collin chose Agents and confirmed the idea. | user |
| 2 | Use Thorough planning. | The placement answer continued planning without choosing a lighter mode. | defaulted |
| 3 | Use the existing Agents details panel and a confirmation. Skip a mockup. | The visible change is a single action with a confirmation and error feedback in the existing panel. | defaulted |
| 4 | Cover leads for work threads, including eligible package leads. | Assistant and project lead conversations have their own lifecycle and queue rules. | defaulted |
| 5 | Use ordinary restart placement for the replacement. | Restart should respect the thread's provider and current account availability. | defaulted |
| 6 | Keep the existing recovery rules for interrupted reviews and checks. | Those assignments can depend on a partial report the outgoing lead had already read. A fresh lead needs a complete set of results before approving a plan or posting a check. | review-round-2 |
| 7 | Continue with automatic restart recovery in scope. | Collin chose Keep going on the restart recovery card. | user |
| 8 | Enable live restart once the current lead has launched a session. | A lead waiting for its first account slot has no running turn or checkout to replace. The replacement itself may wait for an account after the old session stops. | defaulted |
| 9 | Keep current build-approval recovery in scope. | Collin chose Keep going on the build-approval recovery card. | user |
| 10 | Keep resumable build acceptance and pending answers in scope. | Collin chose Keep going on the restart recovery review card. | user |
| 11 | Keep earlier scope changes and interrupted answer relays in restart recovery. | Collin chose Keep going on the restart safeguards card. | user |
| 12 | Continue with shared approval ordering and durable answer recovery. | Collin chose Keep going on the restart recovery card. | user |

## Spec

### Agents control

- In the selected work-thread lead's details, add **Restart lead** near **Open terminal**. Use hub-provided eligibility for a live root lead with a launched session and a recorded checkout. Include a launched lead that is still getting ready. Exclude leads that have yet to get an account slot, assistant and project lead conversations, archived or frozen threads, and other nodes. Keep the existing stopped-lead recovery on the thread page.
- Confirm before sending the request. Explain that restart ends the current turn and retains the thread and its saved work. Cancel leaves the lead running. Disable repeat submission while the request is pending.
- On success, refresh and select the returned lead so its status, model and account are visible when available. Respect a user's selection change while the request is pending. Use the existing waiting state when no slot is available.
- On refusal or failure, keep the error visible through refresh. If the old lead has stopped and there is no replacement, offer a link to its thread for the existing stopped-lead restart. Refresh on a stale request so the old selection does not encourage another restart of the wrong session.
- Generate an attempt identifier in Agents before POST. Bind it to the thread and expected lead at acceptance, and use it in the public response and Agents polling data. If the POST response is lost, use the same identifier to look up the outcome or retry the same request. Provide enough public outcome data to select the replacement by name or keep the error and recovery link visible even if the old lead has disappeared from the tree. Apply an outcome only to the attempt the user started. A repeat of an accepted request does not initiate another stop.

### Restart and recovery

- Extend the authenticated thread restart operation with an explicit, validated expected lead session name for live restart. Existing requests without a target keep their stopped-only behavior. Check the target under the existing coordinated thread lock. Missing, stale or ineligible targets cannot stop a lead. Preserve existing project, package, handoff and admission checks and refuse archived threads on the live path.
- Use the managed session stop lifecycle and require a confirmed stop of the exact named machine session before launching a replacement. If stop is pending or its response is lost, keep the attempt pending and show that restart is in progress. Reconcile against current machine state and retry stop only for the original name while that same request remains pending and eligible. An explicit stop refusal that ends the attempt surfaces an error and resumes normal delivery to the outgoing lead if it is still live. Keep other requests' stop behavior compatible.
- Check target live eligibility only when accepting a new request. When completing an accepted request, recheck thread eligibility and ownership under the coordinated lock before each resumed mutation. A liveness poll marking the original lead ended does not invalidate the attempt. A different current lead or a thread that may no longer start a lead prevents replacement.
- Reuse normal restart placement, worktree, branch and restart context. Preserve saved files, commits and cards. An active turn is interrupted and may be incomplete.
- Save one pending restart attempt before stopping the lead so maintenance can finish an interrupted request. Hold queue delivery to the exact outgoing lead from acceptance until confirmed stop or terminal refusal, including turn-end and automatic retry delivery. Keep new messages queued during the hold. Work already submitted can be interrupted. Add the replacement identity, restart context and queue handoff to saved state before launch. Keep the recovery record through account waiting and its transition to machine launch, until the machine launch is confirmed or definitively fails. Keep attempt internals and launch credentials private using the existing session redaction boundary or equivalent explicit thread redaction. Browser APIs may expose only the necessary public eligibility, progress and outcome fields.
- While restart is pending, accept thread messages into the held outgoing queue or the persisted replacement queue after handoff. Apply the same eligibility to attachment uploads, with existing size, project, archive and handoff checks. Save each successful upload reference in the existing draft store before sending the message. A failed send preserves text and those references so a reload or retry can reuse them. Reflect the hold in the composer and queued-message display. If no live lead exists, keep lead-bound card actions that already require one unavailable with a restart-in-progress explanation. Refused actions stay unanswered and can be pressed again. Taking back a queued message cancels its ordered input record in the same save as removing its queue entry, so neither recovery nor approval replays it.
- Reconcile persisted restart attempts from the hub's recurring session maintenance, including after startup, under the same coordinated thread lock. The existing stopped-lead retry uses the same reconciliation when there is an unresolved replacement. Reuse the persisted identity for idempotent launch retry. Use the machine's exact-name launch and running state to distinguish a launch still in progress, a confirmed running replacement, a definitively stopped or never-started attempt, and an unknown state. A start receipt or absence from a listing alone is insufficient. Unknown and in-progress attempts stay pending. Allocate a fresh name only after confirming the earlier attempt definitively stopped or never started. During reconciliation the UI can show that restart is still in progress.
- Sweep late messages before delivering the recovered replacement queue. On recovery and ordinary stopped-lead retry, retain one fresh restart context first and merge messages from ended leads in enqueue order, preserving the order already recorded for each queue. While fresh restart context is pending, delivery must submit it before other queue entries, including entries automatically prepended after account switches or rate limits clear. During the outgoing delivery hold and before the replacement receives its restart context, disable Send now and refuse stale Send now requests without changing queue order. A definitive launch failure settles the pending attempt and leaves queued messages available for ordinary stopped-lead retry. Concurrent or retried live requests with the old name cannot restart a replacement, including one that is waiting.
- The restart operation stops only the targeted lead. Preserve other managed sessions' ownership records. Resolve a stopped lead addressed by a same-thread message, result card, reviewer/verifier report, child turn failure or child session-ended notice to the current live lead on that thread. If none is live, keep the notification in the addressed lead's queue for the next restart to transfer. Keep existing routing for live recipients and other roles.
- Update `protocol/app/lead.md` so a replacement lead preserves an existing live designer for the still-open mockup assignment on any restart. Include recent feedback already queued or delivered to the retained designer in restart context, using the existing durable queue and sent history. Pass along recoverable user feedback the designer has yet to receive. Feedback from the current lead can resume that designer's revision work without rewriting its historical starter. The replacement follows normal restart rules for review rounds, post-verification and obsolete assignments, where the outgoing lead may have consumed part of the result set.
- On restart, recover recorded user answers to questions with `passes_on` for retained agents. Store the full answer with the question, including conditions from a typed response. A chat resolution of a passed-on question records the complete user answer in addition to its one-line display note. Do not depend on the size of the restart transcript window.
- Tag each reply with the question ID from its recipient. On recovery follow the same-thread `passes_on` chain from the user's question to the originating request, without revisiting a question or sender. Keep ordinary delivery through a healthy live lead and relay. When a recorded answer belongs to an interrupted chain, including when the posting lead or an intermediate relay has ended, failed or been replaced, notify the current lead with the recorded answer and unfinished hop. Check at answer recording, relay failure or exit, and lead recovery. Save the recovery notice or a durable obligation to enqueue it in the same transaction as recording the answer or relay event. Maintenance drains the obligation, including when an event replay is deduplicated. Keep the obligation until the notice is queued once. The current lead completes any plan or approval steps required by the answer before forwarding it directly to the still-live originating agent if that reply is missing. Ordinary and recovered forwards share the same tag. Validate the recipient and thread, deduplicate forwards by tag under the thread lock, and persist the submit ID before dispatch. For a tagged submit, include the machine's turn-end sequence immediately before Enter in both its acceptance and duplicate receipts, including ordinary submits. Compare it with the highest terminal sequence already applied for that recipient. An applied terminal sequence greater than the receipt baseline keeps the turn ended. A terminal sequence at or below that baseline belongs to an earlier turn and must not close the new turn. In both cases record accepted delivery once. For legacy untagged replies or incomplete stored answers, surface the ambiguity for the lead to verify before forwarding.
- Recover an applicable recorded Start building press before replacing approval. Check current hub approval state at recovery, since saved context can predate a press made during account waiting. Treat the latest approval card as the boundary even if withdrawn or unanswered. Never fall back to older cards. Bind new approvals to the committed Spec, mode and applicable pull-back decisions at issuance. Preserve durable thread action order for user chat, Deferred removals and Start building presses. Keep ordered, unprocessed inputs available across restart independent of transcript trimming. Delivery does not mean an input was processed. The lead acknowledges each input it considered using its stable action ID. When applying a scope change, record that ID in the commit that applies or begins the change, so restart can recognize it if acknowledgement was interrupted. Inputs that leave scope unchanged can be acknowledged directly. A new approval binds only reconciled inputs and does not replay already-applied changes. Before honoring either an ordinary or recovered build press, the lead must process earlier user messages and card actions that can change the build scope or mode, including earlier instructions already delivered to the outgoing lead but still unapplied. Restart context can identify the recorded press, but cannot trigger launch before those earlier inputs are reconciled. Apply earlier scope changes through normal review and require fresh approval even when the old committed binding still matches. If a later press is already recorded, durably mark it inapplicable while preserving it in card history. This does not retract an answered card. Use the same applicability rule for the lead's pull-back and mockup-change cutoffs and the hub's handoff and package-conversion gates. An earlier mockup or package request is handled as pre-build once the later press is invalidated. An inapplicable press remains history and does not lock scope, start a build or bar an otherwise eligible action. Handoff stays unavailable while an earlier input remains unreconciled, even if it has already left the delivery queue and the press is inapplicable. Recheck the bound inputs on press and on recovery. A changed binding or a legacy approval without a binding requires a new press before recovered build acceptance. Ignore acceptance bookkeeping when comparing the approved inputs. Reuse a still-current open approval and honor a later valid press on it. Posting or withdrawing an approval during recovery must not supersede a valid press accepted since the last state read.
- Enable the ordered approval protocol when a lead with the updated prompt and acknowledgement command takes ownership. Use a hub-recorded capability from the trusted start path, not a claim in a card. Existing sessions that already loaded the old prompt retain their ordinary approval flow until replaced. An upgraded replacement can read the complete pending inputs and must request fresh consent for an unbound approval. Once active for a thread, the ordered guard cannot be bypassed by a stale or incapable session. If a compatible lead cannot start, surface the existing restart failure and leave the guard in force.
- Use the same approval-card identity for recovered state and the ordinary queued press. They share one resumable build acceptance path and the same earlier-input guard before recording acceptance or launching. Check the acceptance log, Deferred lock where required, and the build launch separately. Resume the first incomplete step in order for the same approval. A completed step is not repeated, and a committed acceptance alone does not skip the Deferred lock or launch. A failure that can be retried keeps the original approval identity.
- Save a sub-lead's exact launch identity and private retry data before dispatch. Use the same exact-name reconciliation as lead launch, including after hub startup. Look for unresolved sub-lead starts across all prior leads in the thread under the thread lock. Reuse the original machine attempt and ownership and adopt it if running. While any candidate may still launch or run, issue no fresh launch. Both normal and recovered approval handling use this guard. The hub continues reconciliation during maintenance. Persist the settled outcome with its wake-up message, or keep an obligation until that message is durably queued once. Queue it to the current lead, or hold it until a lead is available. The result wakes the lead to continue the accepted build or retry after definitive failure, without another user message.
- Update the page-facing restart API contract, the shared message and result rules in `protocol/app/cards.md`, the approval and passed-on question resolution rules in `protocol/app/cards-lead.md`, the relay instructions in `protocol/app/sub-lead.md`, the Agents and approval guides, and the guide index. If the machine API contract changes, update its matching API documentation.

### Validation

- `node --test viewer/test/app-agents.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-packages.test.js viewer/test/app-questions.test.js viewer/test/app-lead-messages.test.js viewer/test/app-session-meta.test.js viewer/test/protocol-rules.test.js`. Cover successful restart, saved worktree and queue reuse, waiting replacement and its eventual launch with a lost response, stale or duplicate target, ineligibility before a lead has launched, interrupted stop versus explicit refusal, protected threads, definitive start failure and retry, hub interruption, held delivery and attachment intake, recorded build approval including a press during waiting, withdrawn supersession, changed approval binding and earlier pending Deferred or chat scope changes on both approval paths, acknowledgement interrupted after a scope commit, mockup changes, handoff or package conversion after approval invalidation, handoff with an unreconciled delivered input, Take back during restart, legacy and upgraded lead protocols, ordinary and recovered delivery of the same press, and hub interruption during sub-lead launch across multiple lead restarts, including durable notification after reconciliation, interruption between log, lock and launch, Send now and automatic prepend ordering, continued child messages, reports and lifecycle notices, and complete passed-on answers including a hub restart before a recovery notice is queued, intermediate exit before or after delivery, delayed duplicate forwards, lost submit acknowledgement with terminal events from the same and earlier turns, and legacy data. Verify chat, full and lean thread lists, Agents, and restart responses expose no private restart or launch data.
- `node --test machine/test/service.test.js machine/test/name-guard.test.js`. If the stop boundary changes, cover exact target and confirmation when tmux still lists the old lead. Use fake tmux.
- `npm --prefix viewer run test:browser -- app-views.spec.js app-threads.spec.js`. Cover Agents confirmation and cancellation, replacement selection after a pending result or lost POST response, persistent failure and recovery, the existing stopped-lead control, and a draft retaining an uploaded attachment after a failed send and reload.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| A forwarded answer could arrive twice if the machine service itself restarts after accepting the submit and before the hub learns its outcome. | This requires machine-service interruption in the brief acknowledgement gap while the terminal survives. The reply tag identifies the same decision. Persisting machine receipts is outside this change. | review-round-12 |
| A delayed original Antigravity Stop hook can be counted after a synthetic end and close the next turn. | This requires the connector fallback to have synthesized the end, then the delayed hook to arrive after the next submit. Fixing connector turn identity is outside this restart change. | review-round-15 |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 0:** n/a (first round, whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An unanswered machine start can leave two leads in the same worktree on retry. | upheld | Keep a recoverable replacement identity and reconcile it before a new launch. |
| Mechanics | major | Hub interruption after launch can strand restart context and queued messages. | upheld | Persist context and queue handoff before machine start. |
| Mechanics | major | Existing restart instructions would stop an active designer even after forwarding is added. | upheld | Mark deliberate restart in context and update the lead instructions. |
| Mechanics | major | Child failure and exit notices can remain on the stopped starter. | upheld | Include lifecycle notices in successor routing. |
| Mechanics | minor | The targeted suite omitted the managed name guard. | upheld | Add the command selected by the test map. |
| Intent | minor | Per-replacement tracking is unnecessary for forwarding. | upheld | Use the thread's live lead when a notification is addressed to a stopped lead. |

### Round 2 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 1:** Durable replacement and queue handoff, restart recovery after an unanswered start, successor routing for child activity, retaining an active designer on deliberate restart, and targeted validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | New notifications can remain on the ended lead when a pending replacement is recovered. | upheld | Move late arrivals before delivering the recovered queue. |
| Mechanics | major | A stored machine start receipt can refer to a process that has exited. | upheld | Require current machine running evidence when recovering a pending launch. |
| Mechanics | major | Ordinary retry can drop deliberate restart context after a replacement failure. | upheld | Preserve the designer on ordinary retry as well, without a separate context marker. |
| Mechanics | major | Other agents keeping their processes does not override the lead's review and check recovery rules. | downgraded | Clarify that the operation stops only the lead; the replacement follows existing review and check gates. No outstanding user decision or saved work depends on retaining a partial result set. |
| Mechanics | minor | The replacement's design feedback can leave the designer marked finished. | upheld | Allow the current lead to reactivate that assignment without changing ownership. |
| Mechanics | minor | Shared card rules still describe delivery to the original lead. | upheld | Update shared message and result rules. |
| Intent | minor | Designer continuity can use existing forwarding for every restart. | upheld | Preserve open mockup assignments on any restart, without a separate context marker. |

### Round 3 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 2:** Confirm the recovered machine session is still running, transfer late notifications, keep existing review and check recovery, preserve current designer assignments across all restart paths, and document notice routing.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Listings can confuse an in-flight launch with an absent process. | upheld | Require exact machine evidence that distinguishes both states and keep unknown attempts pending. |
| Mechanics | major | Hub restart can leave a live-looking attempt without a recovery trigger. | upheld | Reconcile from recurring maintenance and the ordinary retry path under the coordinated lock. |
| Mechanics | major | A retained designer could miss feedback already consumed by the outgoing lead. | upheld | Apply existing unapplied-feedback recovery to the retained designer. |
| Mechanics | minor | Retry could reorder messages across the old and failed replacement queues. | upheld | Merge the queues in enqueue order while retaining each queue's recorded order. |
| Intent | minor | The separate deliberate restart intent has no consumer after a definitive failure. | upheld | Keep only an unresolved operation record for active recovery and settle it on definitive failure. |

### Round 4 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 3:** One pending restart attempt with automatic reconciliation, exact machine launch and running evidence, ordered queue merging during recovery, and replay of pending designer feedback.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A waiting replacement can drop restart recovery before its machine launch. | upheld | Retain the same attempt through account waiting and eventual launch. |
| Mechanics | major | Restarting a first-time waiting lead can leave a checkout the hub never learned about. | upheld | Offer live restart only for a launched lead with a recorded checkout. |
| Mechanics | major | The stop outcome is ambiguous after a lost response. | upheld | Reconcile the original target and distinguish pending stop from an explicit refusal. |
| Mechanics | major | Private launch details could escape through public thread payloads. | upheld | Redact operation internals and verify each affected browser payload. |
| Mechanics | minor | A designer can receive duplicate feedback already being applied. | upheld | Check queued and delivered feedback before forwarding it. |

### Round 5 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 4:** Keep recovery through account waiting and the stop phase, make live restart eligible for launched leads with an existing checkout, redact private launch state, and avoid duplicate feedback forwarding.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Dead-session polling can make an accepted restart look ineligible. | upheld | Separate acceptance eligibility from continuation eligibility. |
| Mechanics | major | An outgoing lead can consume queued messages during stop. | upheld | Hold delivery to the original name while stopping it. |
| Mechanics | major | A recorded Start building press can be ignored after restart. | upheld | Recover a still-current recorded press through the normal build acceptance path. |
| Mechanics | minor | A pending UI request can lose its target when the old node leaves Agents. | upheld | Poll safe outcome data keyed to the attempt. |
| Mechanics | minor | Restart context lacks readable evidence of feedback already sent to a retained designer. | upheld | Include recent matching deliveries and queues in the context. |

### Round 6 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 5:** Pending stop delivery hold, eligibility after liveness polling, recorded Start building recovery, pollable Agents outcomes, and restart context evidence for designer feedback.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | blocking | A withdrawn newer approval can expose an older accepted press. | upheld | Use the latest approval as a boundary regardless of its state. |
| Mechanics | major | Replaying build acceptance can duplicate a sub-lead with an unanswered launch. | upheld | Reconcile or adopt the original launch before permitting another. |
| Mechanics | minor | After the old lead exits, a pending restart has no defined intake path. | upheld | Keep accepting thread messages into the held queue and explain unavailable actions. |
| Mechanics | minor | A lost POST response leaves the browser without the attempt identifier to poll. | upheld | Generate and bind the identifier before POST and reuse it for polling or retry. |

### Round 7 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 6:** Most recent approval as the boundary, reconciliation of an unanswered sub-lead start, message intake during restart, and browser-generated attempt identifiers.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Waiting replacement context can predate an accepted build approval. | upheld | Check current approval state, reuse an open approval and guard against intervening presses. |
| Mechanics | major | An unresolved build can precede the immediately outgoing lead. | upheld | Reconcile outstanding sub-lead launches across all prior leads. |
| Mechanics | minor | Pending message intake omitted uploads. | upheld | Use matching eligibility for uploads and preserve the draft if the send fails. |

### Round 8 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 7:** Current approval state at recovery, unresolved build starts across consecutive lead replacements, and attachment intake while restart is pending.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A recovered approval and its queued press can both trigger build acceptance. | upheld | Use one idempotent path keyed by the approval card. |
| Mechanics | major | A sub-lead launch could leave no retry data if the hub exits after dispatch. | upheld | Save the launch and its retry data before sending it to the machine. |
| Mechanics | major | An accepted build can stall while a replacement waits on sub-lead reconciliation. | upheld | The hub reconciles in maintenance and durably queues the result to the lead. |
| Mechanics | minor | An upload receipt can be lost if restart settles before Send. | upheld | Save successful uploaded references before sending the message and test reload. |

### Round 9 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 8:** One approval acceptance path, durable sub-lead launch and wake-up on recovery, and uploaded draft persistence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Build acceptance can be interrupted between its log, lock and launch. | upheld | Check each effect and resume the first incomplete step for the same approval. |
| Mechanics | major | A saved launch outcome can lose its wake-up if the hub exits before enqueue. | upheld | Persist the wake-up or a durable enqueue obligation with the outcome. |
| Mechanics | major | A passed-on user decision can be consumed by the stopped lead but never reach the waiting agent. | upheld | Recover recorded answers for agents still waiting, using the original question identity. |
| Mechanics | minor | Send now can put a user message ahead of the replacement's context. | upheld | Disable and reject Send now during hold and before context delivery. |

### Round 10 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 9:** Resume build acceptance step by step, make the recovery wake-up durable, forward recorded answers to retained agents, and preserve restart context ahead of Send now.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Ordinary and recovered replies have no stable link to the agent's question. | upheld | Validate a tagged answer and deduplicate its forwarding by the original request ID. |
| Mechanics | major | A one-line card resolution can drop conditions from a chat answer. | upheld | Record the full response with the passed-on question and surface incomplete legacy answers. |
| Mechanics | minor | Automatic prepends can overtake restart context. | upheld | Require context-first delivery for automatic prepends and Send now. |

### Round 11 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 10:** Durable tagged replies, complete stored chat answers, and restart-context priority over automatic prepends.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A sub-lead relay needs its own reply identity at each hop. | upheld | Match the addressed agent's question and use stored links for the next hop. |
| Mechanics | major | A session-wide flag can hide an unanswered question after an unrelated message. | upheld | Derive pending status from the question's forwarding record. |
| Mechanics | major | Current approval state lacks a binding to the plan it approved. | upheld | Bind approvals to the committed build inputs and require a fresh press when the binding is missing or changed. |
| Mechanics | minor | A hub exit after machine acceptance can deliver the same answer twice. | upheld | Save and reuse the machine submit ID for tagged answers. |

### Round 12 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 11:** Durable answer identity and submit ID for each forwarding hop, question-specific pending state, and approval binding to the agreed build inputs.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | blocking | A recorded Deferred removal can precede approval but still be waiting in delivery. | upheld | Apply earlier recorded removals before recovered approval, then obtain fresh approval. |
| Mechanics | major | An intermediate agent can fail after receiving an answer and before forwarding it. | upheld | Recover the stored answer and unfinished hop without repeating the delivered hop. |
| Mechanics | minor | Rare path: machine-service restart can lose an in-memory submit receipt after acceptance. | accepted-risk | Record the narrow duplicate-delivery window in Accepted Risks. |
| Mechanics | minor | The approval guide omits the new fresh-press boundary. | upheld | Update the approval guide and guide index. |

### Round 13 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 12:** Honor recorded Deferred removals before a later approval, recover an unfinished relay after an intermediate agent fails, document approval validity, and record the machine submit-receipt risk.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An answered build press cannot be retracted even when an earlier pull-back invalidates it. | upheld | Mark that consent inapplicable in durable state and update the pull-back rules. |
| Mechanics | major | A retained worker can still be blocked if an intermediate agent stops before receiving the relay. | upheld | Recover the full answer directly to its waiting originating agent without depending on intermediate delivery. |
| Mechanics | major | A duplicate submit receipt can reopen a turn whose failure was already recorded. | upheld | Reconcile receipt delivery without reopening an already-ended turn and keep relay recovery independent of that state. |

### Round 14 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 13:** Explicit invalidation for recorded approval, a direct recovery route to the originating agent, and ordering between submit receipts and terminal turn events.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A later user answer or relay failure can go unnoticed after restart recovery has finished. | upheld | Trigger the same tagged reconciliation on answer recording and relay lifecycle events. |
| Mechanics | blocking | A queued earlier chat instruction can change build scope while committed binding still matches. | upheld | Reconcile earlier ordered scope and mode instructions before recovering a build press. |
| Mechanics | major | Ordinary submit receipts do not identify the turn, so a duplicate receipt can misclassify a terminal event. | upheld | Include a turn sequence baseline in tagged receipts and compare it against applied terminal events. |

### Round 15 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 14:** Reconcile late answers and relay failures, keep earlier chat scope decisions ahead of recovered build acceptance, and correlate tagged submit receipts with terminal events.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | major | Unconditional direct delivery could bypass a healthy relay and its required plan steps. | upheld | Use direct recovery only for interrupted chains and let the current lead apply the decision before forwarding. |
| Mechanics | major | A normal queued approval could bypass the earlier scope-input gate. | upheld | The ordinary and recovered handlers share the same ordering and acceptance checks. |
| Mechanics | major | A saved answer or relay event could lose its recovery notice across hub exit. | upheld | Save the notice or a durable obligation with the triggering change. |
| Mechanics | major | Rare path: a delayed Antigravity Stop hook may follow a synthetic end and a new submit. | accepted-risk | Record the narrow pre-existing connector timing window. |
| Mechanics | minor | Handoff could treat inapplicable approval as a historical build start. | upheld | Teach the handoff stage check to honor applicability. |

### Round 16 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 15:** Limit direct answer recovery to interrupted relays and preserve the lead's plan steps, share the earlier-input gate across both approval paths, save answer-recovery obligations, keep handoff eligibility correct, and record the Antigravity timing risk.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Transcript delivery cannot distinguish a pending instruction from an applied one. | upheld | Record ordered input IDs and acknowledgements, with IDs on scope-change commits. |
| Mechanics | major | The mockup-change cutoff could still treat an inapplicable press as acceptance. | upheld | Apply approval applicability and action order to the mockup rule. |
| Mechanics | major | Package conversion can still refuse a thread solely because an inapplicable press remains in history. | upheld | Share the applicable-press test in the package gate. |

### Round 17 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 16:** Durable ordered-input acknowledgement and consistent applicability for mockup changes and package conversion.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | The package conversion change lacked its targeted test command. | upheld | Add the selected package test plus the direct handoff and question tests. |
| Mechanics | blocking | A lead with an old startup prompt cannot acknowledge inputs under a newly enforced guard. | upheld | Enable the guard for a compatible lead from its trusted launch and preserve the ordinary flow for already-running legacy sessions. |
| Mechanics | major | Take back can leave the separate durable input eligible for replay. | upheld | Remove the queue entry and cancel the action in one save. |
| Mechanics | major | Handoff can export an old approved commit while a delivered input still awaits reconciliation. | upheld | Keep handoff closed with unreconciled ordered inputs. |
| Mechanics | minor | The package eligibility change needs its selected direct test. | upheld | This test was added when triaging the same gap from the intent lane. |

### Round 18 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 17:** Compatibility for already-running leads, cancellation of taken-back inputs, handoff blocked by unreconciled inputs, and targeted package, handoff and question tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A legacy lead has no record of whether it applied delivered scope instructions. | upheld | Pending split decision. If kept here, reconcile committed evidence and ask about genuinely ambiguous scope before fresh approval. |
| Mechanics | major | A partial legacy acceptance and an unbound press need a safe way to use fresh consent. | upheld | Pending split decision. If kept here, define how fresh approval resumes incomplete steps without rewriting history. |
| Mechanics | major | A scope input read through recovery can still be taken back before queue submit. | upheld | Pending split decision. If kept here, atomically claim the input or check cancellation before applying it. |
| Mechanics | minor | The new handoff refusal is missing from the handoff guide. | upheld | Pending split decision. If kept here, update the handoff guide and index. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|

## Log
