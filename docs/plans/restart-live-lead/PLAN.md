---
slug: restart-live-lead
status: verifying
created: 2026-12-06
---

# Restart a live lead from Agents

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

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
| 13 | Split automatic build-approval recovery into a follow-up. | Collin chose Split it off. Keep the Agents restart, queued work and answers to waiting agents here. | user |
| 14 | Keep queue recovery and safe Take back in scope. | Collin chose Keep going on the queue recovery card. | user |
| 15 | Split broader terminal submit recovery into a follow-up. | Collin chose Split it off. Keep the restart stop and queue handoff here. | user |
| 16 | Keep archive coordination and forwarded-event recovery in scope. | Collin chose Keep going on the restart cleanup card. | user |
| 17 | Keep exact launch retry and the Archive and handoff boundaries in scope. | Collin chose Keep going on the restart retry card. | user |
| 18 | Keep durable Archive recovery for an account-waiting replacement. | Collin chose Keep going on the Archive recovery card. | user |
| 19 | Split Archive during restart and partial-Archive recovery into a follow-up. | Collin chose Split it off. Keep a clear Archive wait during pending restart in this thread. | user |
| 20 | Keep restart coordination with project removal and handoff. | Collin chose Keep going on the restart coordination card. | user |
| 21 | Keep startup permission gating and recovery notices for waiting agents. | Collin chose Keep going on the startup safeguards card. | user |
| 22 | Defer staged activation and advanced answer recovery to a follow-up. | Collin narrowed the change to ship the core Agents Restart lead button. | user |
| 23 | Reuse normal lead startup and defer extra startup retry to a follow-up. | Collin asked to keep startup close to the existing Restart path so this change can build. | user |

## Spec

### Agents control

- In the selected work-thread lead's details, add **Restart lead** near **Open terminal**. Use hub-provided eligibility for a live root lead with a launched session and a recorded checkout. Include a launched lead that is still getting ready. Exclude leads that have yet to get an account slot, assistant and project lead conversations, archived or frozen threads, and other nodes. Keep the existing stopped-lead recovery on the thread page.
- Confirm before sending the request. Explain that restart ends the current turn and retains the thread and its saved work. Cancel leaves the lead running. Disable repeat submission while the request is pending.
- On success, refresh and select the returned lead so its status, model and account are visible when available. Respect a user's selection change while the request is pending. Use the existing waiting state when no slot is available.
- On refusal or failure, keep the error visible through refresh. If the old lead has stopped and there is no replacement, offer a link to its thread for the existing stopped-lead restart. Refresh on a stale request so the old selection does not encourage another restart of the wrong session.
- Generate an attempt identifier in Agents before POST. Bind it to the thread and expected lead at acceptance, and use it in the public response and Agents polling data. If the POST response is lost, use the same identifier to look up the outcome or retry the same request. Provide enough public outcome data to select the replacement by name or keep the error and recovery link visible even if the old lead has disappeared from the tree. Apply an outcome only to the attempt the user started. A repeat of an accepted request does not initiate another stop.

### Restart and recovery

- Extend the authenticated thread restart operation with an explicit, validated expected lead session name for live restart. Existing requests without a target keep their stopped-only behavior. Check the target under the existing coordinated thread lock. Missing, stale or ineligible targets cannot stop a lead. Preserve existing project, package, handoff and admission checks and refuse archived threads on the live path.
- Before disturbing the old lead, confirm the machine is reachable, supports the live-restart protocol, and passes the existing machine-to-hub commit version gate used for lead starts. Refuse incompatible machines visibly and leave the session running. Use the managed session stop lifecycle and require a confirmed stop of the exact named machine session before launching a replacement. If stop is pending or its response is lost, keep the attempt pending and show that restart is in progress. Reconcile against current machine state. Before stop dispatch, loss of eligibility cancels the stop. Once the user-authorized stop is dispatched, reconcile or retry that same exact stop to settle it even if replacement is no longer eligible. Loss of eligibility prevents launch, and never authorizes a stop of any other lead. An explicit stop refusal that ends the attempt surfaces an error and resumes normal delivery to the outgoing lead if it is still live. Retain dispatch evidence and pending paste ownership for the exact old terminal until its stop is confirmed. A refused stop that leaves the terminal running must not clear that state before resuming ordinary delivery. On confirmed stop or retirement, close startup and permission cards and holds only for that ended identity, whether it was the outgoing lead or a retired replacement. Late events from the ended identity cannot reopen them. Keep other requests' stop behavior compatible.
- Check target live eligibility only when accepting a new request. When completing an accepted request, recheck thread eligibility and ownership under the coordinated lock before each resumed mutation. A liveness poll marking the original lead ended does not invalidate the attempt. A project removal in progress is a temporary admission block: pause new stop and launch dispatch, keep the attempt and queue, and recheck eligibility when removal settles. Preserve reconciliation of any exact stop or launch already dispatched. If removal fails and the project stays connected, resume the same attempt. Serialize the final admission check, durable dispatch decision and actual invocation of the prepared machine request with publication of the project-removal marker. Use a short canonical-project dispatch lock dedicated to those steps. Restart takes it after acquiring the coordinated thread lock. Project removal takes it only while changing its marker, inside its existing project operation. Code holding the dispatch lock must not acquire a thread lock or the general project lock. Release it before awaiting the machine response. Existing stub creation, package and handoff callers keep their current lock order. Apply the boundary on request and maintenance entry points. A confirmed project disconnect, different current lead or other permanent thread restriction prevents replacement. Report cancellation with a visible reason. Before a stop is dispatched, release the outgoing delivery hold immediately. After dispatch, keep the hold until exact stop or definitive refusal is confirmed. Resume delivery only after definitive refusal or cancellation before dispatch, and only if the original lead remains current and normal delivery rules allow it. Otherwise retain its queue for an eligible lead. In the same settlement retire any unlaunched waiting replacement, preserve its queue, and remove it from slot retries. The slot retry must recheck the same attempt and eligibility under the coordinated lock before dispatch. If a replacement launch was already dispatched, cancel that exact machine identity, including an in-flight start. Make cancellation win over a late copy of the same launch request. Keep cleanup pending until the machine confirms that replacement is neither starting nor running. Preserve its queue and block competing starts until confirmation. Apply a replacement delivery hold from reservation through confirmed launch and eligibility under the coordinated lock. Ready callbacks, turn-end events and queue retries cannot bypass that hold. Keep it in force throughout cancellation cleanup; only a confirmed eligible replacement can receive its queue. Archive checks for an unresolved live restart under the same coordinated lock before any archive side effects. While restart is pending, including a replacement waiting for an account or cleanup confirmation, refuse Archive with a restart-in-progress explanation and leave the restart unchanged. Once restart settles, apply existing Archive behavior. Archiving during a pending restart and recovery from a partial Archive are separate follow-up work. Refuse handoff export before push or freeze and refuse import advance before claiming the remote branch or changing the checkout while restart is active or exact-session cleanup is still unresolved. A cancelled attempt is still guarded until the machine confirms retirement of its dispatched replacement identity, including protection against late arrivals. Re-evaluate ordinary handoff eligibility only after settlement and cleanup. Never launch on the cancelled attempt or stop a different lead.
- Reuse normal restart placement, worktree, branch and restart context. Preserve saved files, commits and cards. An active turn is interrupted and may be incomplete.
- Save one pending restart attempt so maintenance can finish an interrupted request. Under the coordinated lock, record stop dispatch intent durably before sending any machine stop request. Recovery treats saved intent as dispatched even if the machine never received the request. Hold queue delivery to the exact outgoing lead from acceptance until confirmed stop or terminal refusal, including turn-end and automatic retry delivery. Keep new messages queued during the hold. Work already submitted can be interrupted. Save the replacement identity, restart context and queue handoff before launch.
- Use normal lead placement and the existing start and account-slot waiting flow. Before dispatch, save the exact replacement identity and selected provider, account and model along with the launch intent. Check machine compatibility and effective permissions immediately before the prepared launch is invoked. Take the settings lock last inside the project dispatch boundary to order the final permission read against writes. Persist the request state before taking the settings lock. After invoking the prepared launch and recording it as pending, release the settings, dispatch and coordinated thread locks before awaiting the response. This lets callbacks and thread input progress while the machine starts. Reacquire the coordinated lock and reload the same attempt and target before applying the response.
- On a successful start or read-only recovery of an unanswered start, match the exact current running machine identity and the placement already selected. Preserve newer ready, turn-end and failure events for that identity. Under the same project dispatch boundary used for removal marker publication, recheck project admission and adopt the replacement and release its delivery hold in a settings-serialized save conditional on current eligibility and effective permissions. The lock covers the durable adoption decision and does not cover queue draining. If project removal is temporarily in progress, keep the exact replacement pending and its queue held. Recheck after removal settles and adopt the same eligible replacement if removal failed. Only a permanent restriction or mismatched permissions retires the identity without delivering its queue. Normal settings apply at process dispatch. Staged activation is follow-up work.
- Use normal connector readiness and startup behavior. A replacement does not request a new account switch until it is adopted. It uses existing account rules after adoption. The restart adds no startup-limit detection, alternate-account recovery, or automatic replay of an unanswered machine launch. Preserve queues and surface definitive startup failures through stopped-lead retry. Keep private launch data out of browser responses.
- While restart is pending, accept thread messages into the held outgoing queue or the persisted replacement queue after handoff. Apply the same eligibility to attachment uploads, with existing size, project, archive and handoff checks. Save each successful upload reference in the existing draft store before sending the message. A failed send preserves text and those references so a reload or retry can reuse them. Reflect the hold in the composer and queued-message display. If no live lead exists, keep lead-bound card actions that already require one unavailable with a restart-in-progress explanation. Refused actions stay unanswered and can be pressed again. Persist enough dispatch evidence before submitting work-thread lead queue entries for restart to distinguish known-unsent entries from ones that may have reached the terminal. Keep Take back available for known-unsent entries. Treat an entry that may have reached the terminal as dispatched until ordinary delivery confirms otherwise. If the old lead's acknowledgement was lost and the entry is still queued after confirmed stop, retain the entry for the replacement and flag in restart context that it may have reached the outgoing lead. Do not turn a missing acknowledgement into silent loss or make that entry eligible for Take back.
- Maintenance reconciles a saved live restart by the exact old and new identities. Exclude a reserved replacement from ordinary absence-based liveness polling until its launch is reconciled. A missing terminal in the ordinary list must not mark that replacement ended or post a session-ended card. Before ordinary stopped-lead restart launches, reconcile any pending live restart, including a still-unconfirmed stop. If the one replacement launch may have reached the machine, use read-only evidence to adopt an existing eligible replacement or establish that cleanup is required. Do not resend an unanswered start or launch a second replacement automatically. If the expected replacement is absent after a lost launch response, retire that exact identity before reporting failure, so a delayed POST cannot start it. A confirmed provider exit before adoption follows the same exact cleanup and stopped-lead retry, even if the machine returned a successful start receipt. Unknown or in-progress outcomes stay pending while the machine resolves them. After a definitive failure and confirmed cleanup, the thread's existing stopped-lead restart offers a new attempt with current placement and the preserved queue.
- Sweep late messages before delivering the recovered replacement queue. On recovery and ordinary stopped-lead retry, retain one fresh restart context first and merge messages from ended leads in enqueue order, preserving the order already recorded for each queue. While fresh restart context is pending, delivery must submit it before other queue entries, including entries automatically prepended after account switches or rate limits clear. For the first restart-context submit only, persist the submit ID and reconcile a duplicate receipt with its machine turn boundary. Use an end boundary only when the connector accepted the terminal event for forwarding and the machine can identify it in the receipt. Ignore raw sequence increments for discarded events. Record acceptance once without reopening a turn whose end or failure was already applied. If receipt recovery learns the turn ended before the matching terminal event reaches the hub, hold later queued entries until that matching event is applied. A replayed receipt or terminal event for the earlier turn cannot change a newer turn. Keep broader terminal receipt and Enter behavior in the follow-up. During the outgoing delivery hold and before the replacement receives its restart context, disable Send now and refuse stale Send now requests without changing queue order. A definitive launch failure settles the pending attempt and leaves queued messages available for ordinary stopped-lead retry. Concurrent or retried live requests with the old name cannot restart a replacement, including one that is waiting.
- The restart operation stops only the targeted lead. Preserve other managed sessions' ownership records. Resolve a stopped lead addressed by a same-thread message, result card, reviewer/verifier report, child turn failure or child session-ended notice to the current live lead on that thread. If none is live, keep the notification in the addressed lead's queue for the next restart to transfer. Keep existing routing for live recipients and other roles.
- Preserve ordinary queued messages, card answers and same-thread agent reports when handing off to the replacement. Use the existing restart context and question workflow. Update the lead's restart instructions to keep a live designer when that designer's mockup assignment is still open, preserving its ordinary queue and routing its later result to the new lead. Record sender eligibility for ordinary revision feedback when the current lead queues it. Clear the retained designer's finished status only after successful delivery of that eligible feedback, even if another lead has since replaced its sender. Preserve historical ownership. Recovery of already-consumed answers, interrupted relays, answer tags and clarification deduplication are follow-up work. This restart introduces no new answer protocol or agent waiting indicator.
- Continue to use the existing build-approval workflow after a lead restarts. Preserve its cards and queued presses as part of the ordinary queue handoff. Live restart does not itself replay approval acceptance, change approval eligibility or initiate a build. Automatic recovery of interrupted build approvals is a separate follow-up.
- Update the page-facing restart API contract, the shared stopped-lead message and result routing rules in `protocol/app/cards.md`, the designer continuity rule in `protocol/app/lead.md`, the Agents guide, the message and Archive refusal entries in the Threads guide, the handoff guide, and the guide index. If the machine API contract changes, update its matching API documentation.

### Restart flow

```mermaid
flowchart TD
  Select[Select the live lead in Agents] --> Confirm{Restart this lead?}
  Confirm -- Cancel --> Keep[Keep the lead running]
  Confirm -- Restart --> Stop{Can the current lead be stopped?}
  Stop -- Stop failed --> Refused[Show why restart could not proceed]
  Stop -- Stopped --> Start{Can a replacement be started?}
  Start -- Start failed --> Retry[Open the thread to try again]
  Start -- Started or waiting --> Replacement[Show the replacement in Agents]
```

### Validation

- `node --test viewer/test/app-agents.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-remove-project.test.js viewer/test/app-lead-messages.test.js viewer/test/app-session-meta.test.js viewer/test/protocol-rules.test.js`. Cover exact target and replay protection, compatibility before stop, hub interruption during stop and launch, queue and worktree reuse, account waiting, early callbacks, cleanup after loss of eligibility, deterministic permission-write contention at launch dispatch and adoption, delayed or lost launch response without a second automatic start, early startup events and incoming messages proceeding while awaiting launch, slow machine preparation before terminal creation without a false session-ended card, provider exit after a successful start response but before adoption, and the stopped-only recovery path. Cover project removal dispatch and adoption coordination, including contention with marker publication during adoption and adoption of the same replacement after a removal refusal, and concurrent stub or package creation, Archive and handoff refusal without side effects while pending, safe attachment and queue delivery, restart context ordering and lost acknowledgement, Take back for known-unsent entries, ordinary child reports and card answers, and an active designer retaining its queue and result and reopening on successful feedback delivery after the sender has itself restarted. Verify the restart, Agents and thread APIs expose no private launch data.
- `node --test machine/test/service.test.js machine/test/name-guard.test.js`. Cover exact stop and launch identity, stop pending when the old terminal is still running, preservation of submit state after unsuccessful stop, and a delayed launch after retirement. Cover a connector-discarded terminal event that must not establish a restart-context receipt boundary. Use fake tmux.
- `npm --prefix viewer run test:browser -- app-views.spec.js app-threads.spec.js`. Cover Agents confirmation and cancellation, replacement selection after a pending result or lost POST response, persistent failure and recovery, the existing stopped-lead control, and a draft retaining an uploaded attachment after a failed send and reload.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| A delayed original Antigravity Stop hook can be counted after a synthetic end and close the next turn. | This requires the connector fallback to have synthesized the end, then the delayed hook to arrive after the next submit. Fixing connector turn identity is outside this restart change. | review-round-15 |
| The machine can change commits between the final start preflight and receipt of its POST. | This requires the machine upgrade to land between the reachable matching-version check and dispatch. The request still targets the same identity and is checked against current permissions. | review-round-32 |
| After a hub interruption and machine rollout between saving stop intent and sending the original stop, exact-stop recovery may reach an incompatible service. | This requires the hub to stop in the gap before dispatch and the machine version to change before that stop's recovery. Recovery still targets only the explicitly authorized original session. | review-round-35 |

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
| Mechanics | major | A legacy lead has no record of whether it applied delivered scope instructions. | upheld | Moved to the build-approval recovery follow-up with the split. |
| Mechanics | major | A partial legacy acceptance and an unbound press need a safe way to use fresh consent. | upheld | Moved to the build-approval recovery follow-up with the split. |
| Mechanics | major | A scope input read through recovery can still be taken back before queue submit. | upheld | Moved with the ordered approval ledger. Ordinary queued Take back remains in the live-restart plan. |
| Mechanics | minor | The new handoff refusal is missing from the handoff guide. | upheld | Moved with the approval-related handoff gate. |

### Round 19 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 18:** Split out automatic approval acceptance recovery, durable scope-input acknowledgement, sub-lead launch replay, and approval-specific handoff and package changes. Preserve the live lead restart, ordinary approval flow, queues, and waiting-agent answers.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Stopped-only restart can bypass a pending stop before a replacement exists. | upheld | Check and reconcile the whole pending attempt on the stopped-only path. |
| Mechanics | major | Loss of eligibility can leave the old lead held forever. | upheld | Settle with a visible refusal, release the hold and preserve queue and safety evidence. |
| Mechanics | minor | Lost old-lead submit acknowledgement leaves transfer semantics unclear. | upheld | Retain ambiguous entries, disclose possible prior delivery and preserve Take back only for known-unsent entries. |
| Mechanics | minor | Agents can hide a tracked waiting question before the tagged reply arrives. | upheld | Use matching delivery evidence for the tracked waiting indicator. |

### Round 20 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 19:** One pending attempt across both restart entry points, terminal ineligibility and queue release, ambiguous outgoing submit handling, and tracked waiting state in Agents.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An ineligible waiting replacement can remain in ordinary slot retries. | upheld | Retire it and preserve its queue in the same terminal settlement. |
| Mechanics | major | An ordinary submit can reach the old lead before the hub saves dispatch evidence. | upheld | Save the dispatch marker and submit ID before contacting the machine. |
| Mechanics | minor | A pre-update relay cannot clear a tagged waiting indicator with an ordinary reply. | upheld | Keep the ordinary reply and waiting display path for agents without tagging support. |

### Round 21 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 20:** Retire ineligible waiting replacements, persist dispatch evidence for ordinary messages before sending, and support retained relays that cannot tag replies.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Lost acknowledgement for restart context can mark a finished turn busy and strand the queue. | upheld | Use turn-correlated receipts for restart context and ordinary lead queue entries. |
| Mechanics | major | A refused submit can leave input in the terminal, making Take back unsafe. | upheld | Restore Take back only for confirmed absence of terminal input. |
| Mechanics | minor | Startup and permission cards for the outgoing lead can stay open after stop. | upheld | Close that lead's prompts when stop is confirmed and ignore late prompt events. |

### Round 22 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 21:** Apply submit receipt sequencing to ordinary lead entries and restart context, require absence of terminal input before restoring Take back, and close the stopped lead's startup and permission prompts.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Send now can mix a different message into a terminal with an unresolved paste. | upheld | Reconcile by submit ID on the machine and hold overtaking delivery on the hub. |
| Mechanics | major | An older duplicate receipt can apply ended state to a newer turn. | upheld | Record its delivery without overwriting the latest accepted submit's turn state. |

### Round 23 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 22:** Keep pending paste ownership tied to the submit ID and prevent late receipts from changing newer turn state.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An unconfirmed stop clears pending paste and receipt state while the old terminal can still run. | upheld | Preserve the stopped target's dispatch safety until its terminal is confirmed gone. |
| Mechanics | major | Startup role submissions do not carry the identity needed by pending paste ownership. | upheld | Moved to the terminal-delivery follow-up. |
| Mechanics | major | A delayed queue receipt can overwrite a newer manually started turn. | upheld | Moved to the terminal-delivery follow-up. |

### Round 24 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 23:** Split shared terminal message recovery out of the Agents restart. Keep stop confirmation, retained submit evidence, restart context order, queue handoff and waiting-agent answers.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A lost acknowledgement for the replacement's first context can strand the transferred queue. | upheld | Reconcile the first restart-context submit against its own turn boundary without changing broader terminal delivery. |
| Mechanics | major | An unanswered replacement launch can finish after restart becomes ineligible. | upheld | Cancel the exact identity, prevent a late launch, and keep the queue and safety check until the machine confirms cleanup. |

### Round 25 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 24:** Recover the replacement's first context receipt before continuing its queue, and cancel the exact in-flight replacement after eligibility is lost.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An unconfirmed or cancelled replacement can drain its queue from a machine callback. | upheld | Hold all delivery until launch and eligibility are confirmed under the coordinated lock. |
| Mechanics | major | Cancelling after the outgoing stop was dispatched can release its queue before it dies. | upheld | Keep the outgoing hold until exact stop or definitive refusal is confirmed. |
| Mechanics | major | A late end event from restart context can make the next turn look idle. | upheld | Apply the matching terminal event before advancing and ignore duplicate events for the older turn. |
| Mechanics | major | A lost receipt for a tagged answer can strand its recipient's queue. | upheld | Apply the same receipt recovery to tagged answers. |

### Round 26 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 25:** Hold outgoing and replacement delivery through stop and launch reconciliation or cancellation, wait for the matching first-context terminal event, and apply scoped receipt recovery to tagged answers.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A never-received stop can hold delivery after launch eligibility is lost. | upheld | Reconcile the already-authorized exact stop even if replacement is barred. |
| Mechanics | major | Archive can touch the worktree while a replacement is still starting. | upheld | Coordinate Archive with restart cancellation before dispatching the machine archive. |
| Mechanics | major | A connector-discarded event can advance the raw machine sequence without reaching the hub. | upheld | Use forwarded event evidence for receipt recovery and test discarded events. |

### Round 27 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 26:** Finish the authorized exact stop if launch eligibility changes, coordinate pending restart with Archive and handoff, and use forwarded terminal-event evidence for scoped receipt recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A hub crash could forget a stop already sent on the network. | upheld | Persist stop dispatch intent under the lock before sending the stop request. |
| Mechanics | major | An older machine could kill the lead and reject its replacement. | upheld | Check compatibility before stopping any live lead. |
| Mechanics | minor | Handoff waiting behavior is absent from the guide requirements. | upheld | Add the handoff guide and index to the matching documentation. |

### Round 28 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 27:** Durable stop dispatch intent, machine compatibility checked before interrupting a session, and handoff guide coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An unanswered launch can arrive after ordinary retry allocates a fresh name. | upheld | Reuse or retire the original identity before permitting a fresh start. |
| Mechanics | major | Archive can cancel a replacement before rejecting an archive request. | upheld | Preserve current Archive refusal checks before mutating the restart. |
| Mechanics | minor | Handoff export and import advance lack explicit validation. | upheld | Cover both entry points before and after restart settles. |

### Round 29 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 28:** Retire an unanswered launch identity before replacing it, run Archive's existing checks before cancellation, and exercise both handoff entry points.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Package readiness checks and restart cancellation can deadlock or use stale readiness. | upheld | Release the settings lock for cleanup and recheck under it before archive dispatch. |
| Mechanics | major | Same-name retry can rerun placement and show the wrong account or model. | upheld | Save and reuse the exact private machine start request. |
| Mechanics | major | Capability alone can pass while the machine commit would reject replacement. | upheld | Apply the existing commit version gate before stop. |
| Mechanics | minor | Pending restart guard did not name handoff's effects before checkout changes. | upheld | Guard export push and freeze and the import claim explicitly, with targeted coverage. |

### Round 30 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 29:** Persist the exact machine launch body, run the existing version gate before stop, release and recheck the settings lock around Archive cleanup, and guard handoff effects before checkout changes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Saved launch replay can skip the current machine version gate. | upheld | Recheck before process creation and preserve read-only reconciliation and cleanup. |
| Mechanics | major | Saved launch parameters can use superseded permissions for a new process. | upheld | Require current effective permissions or retire the old identity before replacement under the current policy. |
| Mechanics | major | A machine-side Archive refusal can arrive after restart cancellation. | upheld | Keep a restarting thread unchanged on refusal; only retire a slot waiter after Archive succeeds. |

### Round 31 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 30:** Recheck machine version and permissions on launch replay, and make Archive non-mutating while a stop or launch is unsettled.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | The guide list did not specify the new Archive refusal. | upheld | Name the Threads guide's Archive refusal entry. |
| Mechanics | major | A lost Archive response can leave a waiter launchable after the checkout was archived. | upheld | Persist the hold and reconcile the archive result before retiring or restoring the waiter. |
| Mechanics | major | A compatible running replacement has no defined outcome after the machine commit changes. | upheld | Adopt a verified existing process. Wait visibly for an update only when a launch is still needed. |

### Round 32 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 31:** Save Archive holds across hub restart and distinguish adopting an existing launch from dispatching a new one during a machine version mismatch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Saving Archive intent before POST can leave an unknown outcome when no request was sent. | upheld | Reconcile and retry a durable exact Archive operation, including a machine pending-stop result. |
| Mechanics | major | A partial Archive can remove the lead checkout before reporting failure. | upheld | Verify the checkout before restoring the waiter and preserve its queue if recovery needs cleanup. |
| Mechanics | major | Rare path: machine update can land between final version check and launch POST. | accepted-risk | Record the narrow machine rollout race. |

### Round 33 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 32:** Resume the same Archive after hub interruption or a machine pending stop, verify the checkout after partial Archive, and record the narrow machine version race.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | blocking | Ordinary stopped-lead restart cannot reattach a retained branch after partial Archive removes the checkout. | upheld | Moved to the Archive coordination follow-up. |
| Mechanics | major | Replayed Archive can execute after package eligibility changes. | upheld | Moved to the Archive coordination follow-up. |
| Mechanics | minor | Machine validation omits pending and completed replay of the same Archive operation. | upheld | Moved with Archive outcome replay. |

### Round 34 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 33:** Split archiving during restart and partial-Archive recovery. Archive now waits without changing either operation while a restart remains pending, and resumes its existing behavior after restart settles.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A temporary project-removal marker can retire a waiter after Archive refuses removal. | upheld | Pause dispatch while removal is in progress and resume the same attempt if the project remains connected. |

### Round 35 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 34:** Treat project removal in progress as a temporary admission block and resume the same attempt if removal fails.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Project removal can publish its marker between restart admission and dispatch. | upheld | Serialize the final check and dispatch with marker publication in canonical project-then-thread lock order. |
| Mechanics | major | Rare path: hub interruption plus rollout before the original stop reaches the machine. | accepted-risk | Record the narrow combined failure window. |

### Round 36 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 35:** Share a dispatch boundary with project removal and record the interruption-plus-rollout risk.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | blocking | Project-then-thread restart locking conflicts with stub and package work that already holds a thread lock. | upheld | Use a dedicated dispatch lock as the innermost lock for both restart and removal marker publication. |
| Mechanics | major | Handoff can proceed during cancellation before a delayed launch is fenced. | upheld | Guard both handoff paths until exact launch retirement and stop cleanup are confirmed. |

### Round 37 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 36:** Use a dedicated inner dispatch lock without changing the lock order of stub creation, package and handoff. Hold handoff until exact-session cleanup completes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A permission write can occur between the final check and invocation of a launch. | upheld | Use the settings lock for the final permission read and prepared dispatch, with persistence outside that lock. |
| Mechanics | minor | Project removal checks lacked their targeted regression suite. | upheld | Add the project removal test file to validation. |

### Round 38 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 37:** Order permission writes against launch dispatch and cover the existing project removal suite.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A permissions write can occur between confirmation and releasing the replacement's queue. | upheld | Condition adoption and hold release on current settings in the same serialized save. |
| Mechanics | minor | A preparation-only test can miss the gap between final read and POST. | upheld | Require deterministic contention at dispatch on first launch and replay. |

### Round 39 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 38:** Check permissions atomically with replacement adoption and exercise deterministic settings contention at dispatch and adoption.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A provisional replacement can execute its connector startup prompt before permission-confirmed adoption. | upheld | Gate the first agent turn on durable adoption and exact-identity machine activation. |
| Mechanics | major | A lead can receive a recovery notice and stop before forwarding. | upheld | Regenerate the notice for the next lead while the original question still lacks a forwarding record. |
| Mechanics | minor | A discarded provisional replacement can leave startup and permission prompts open. | upheld | Clear prompts for every retired restart identity and ignore its late prompt events. |

### Round 40 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 39:** Hold connector startup until adoption, regenerate unforwarded answer notices for a successor lead, and close prompts for retired replacements.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Adoption could clear recovery before a still-held process is activated. | upheld | Persist the exact activation obligation and wait for confirmation before queue release. |
| Mechanics | major | First activation can start a provider after version or permission changes. | upheld | Apply the process-creation gates to activation and define wait or retirement. |
| Mechanics | minor | Queue handoff and successor recovery can both add the same answer notice. | upheld | Merge notices by the original question ID before providing the new lead's queue. |

### Round 41 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 40:** Keep activation durable through confirmation, apply current settings and version checks at activation, and merge answer notices across queue handoff.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A definitive provider startup failure can leave a parked identity looking pending forever. | upheld | Retire the failed identity, preserve the queue and expose stopped-lead retry after confirmation. |
| Mechanics | major | A delayed activation can win after the hub tries to retire its identity. | upheld | Fence launch and activation together and confirm no process before settling retirement. |
| Mechanics | minor | A queued card answer can duplicate a newly created recovery notice. | upheld | Merge all actionable answer entries by the original question ID. |

### Round 42 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 41:** Settle definitive activation failure, fence late activation during retirement, and deduplicate recovered notices against queued card answers.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An idle terminal can accept typing between adoption and activation. | upheld | Gate all turn-starting input through checked machine activation. |
| Mechanics | major | A historical activation receipt can report success after the provider exits. | upheld | Require current running evidence and send startup exits through exact cleanup and stopped-lead retry. |
| Mechanics | major | Origin-only deduplication can discard a later clarification. | upheld | Match the specific stored answer and preserve distinct answers and their conditions in order. |
| Mechanics | minor | Hub fixtures alone cannot verify machine retirement against in-flight activation. | upheld | Cover retirement and late activation in the fake-tmux machine suite. |

### Round 43 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 42:** Move staged activation and advanced answer recovery into a follow-up. Use normal connector startup with existing dispatch permissions, and retain confirmed stop, exact replacement identity, ordinary queued work and answers, and child report routing.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | An account switch during startup can respawn a replacement before adoption. | upheld | Record the limit and defer switching until adoption. |
| Mechanics | major | Ordinary restart instructions can stop a designer that still has queued feedback for an open assignment. | upheld | Keep the live designer and its queue for the current assignment. |
| Mechanics | minor | Sequential permission tests do not exercise the lock boundaries that remain. | upheld | Keep deterministic dispatch and adoption contention tests. |

### Round 44 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 43:** Defer pre-adoption account respawn, retain a live designer's ordinary queue for an open assignment, and explicitly test permission-lock contention.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A deferred account switch could strand the adopted lead if the hub exits before that switch request arrives. | upheld | Do not start a deferred switch from live restart. Settle startup exhaustion with exact retirement and normal stopped-lead retry. |
| Mechanics | minor | Revision feedback from a replacement lead could leave a retained designer marked finished. | upheld | Reopen on delivery of successor feedback and cover the visible status. |

### Round 45 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 44:** Use stopped-lead retry after pre-adoption account exhaustion rather than deferring a switch, and reopen a retained designer on successor feedback.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Startup limit can be recorded on the machine but not yet delivered to the hub. | upheld | Check exact startup evidence and record retirement before acknowledging a known startup limit. |
| Mechanics | major | A start receipt can overwrite newer ready or terminal state from the same replacement. | upheld | Preserve newer per-identity lifecycle evidence when adopting. |
| Mechanics | minor | Queued revision feedback can outlive the lead that sent it. | upheld | Validate the sender at enqueue and reopen only on delivered eligible feedback. |

### Round 46 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 45:** Use normal lead startup and account waiting. Reconcile an unanswered launch without replay or automatic second attempts. Move startup-limit detection and special startup retries into a follow-up.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Temporary project removal can retire an already-dispatched replacement even if removal later fails. | upheld | Hold that exact replacement and inspect adoption again after the marker clears. |
| Mechanics | minor | Waiting for launch while holding the thread lock can block machine callbacks and input. | upheld | Dispatch durably, release the locks, and reload the attempt under the coordinated lock for adoption. |

### Round 47 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 46:** Keep the same replacement during temporary project removal and release the thread lock while awaiting the launch response.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | Absence-based polling can mark a reserved replacement dead while the machine is still preparing launch. | upheld | Keep that identity out of ordinary absence-based polling until exact launch reconciliation settles it. |
| Mechanics | major | Project removal can publish its marker between adoption eligibility and the queue-release save. | upheld | Adopt under the same short dispatch boundary that orders project marker publication. |

### Round 48 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family yes.

**Changed since Round 47:** Exclude reserved replacements from absence-based polling and serialize the durable adoption decision with project removal.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Mechanics | major | A replacement can exit before adoption even after the machine returned a successful receipt. | downgraded | The Spec already requires current running evidence for adoption and exact cleanup before stopped-lead retry. Name a confirmed exit as the same failure and test the successful-POST case. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | tricky — Confirm exact machine stop, launch and restart-context receipt | machine/ | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-6 | service and name guard | done |
| T2 | tricky — Coordinate restart acceptance, exact stop, replacement and recovery | viewer/app lifecycle, routes and projections, restart tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-7 | hub, Agents, handoff, project removal and restart tests | done |
| T3 | tricky — Add Agents restart and show thread queue hold | viewer/pages and app views/threads browser tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-3 | app-views and app-threads browser specs | done |
| T4 | tricky — Preserve queue entries, restart context and child routing | viewer/app queue, card and lifecycle integration after T2, dedicated queue tests, and the stopped-starter report-routing regression in `viewer/test/app-hub.test.js:2485` | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-10 | lead messages, session meta, restart queue and hub tests | done |
| T5 | Document restart APIs and guide behavior | viewer/app/API.md and docs/guide/ | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-8 | protocol checks and source references | done |
| T6 | tricky — Route same-thread cards and record designer feedback eligibility | viewer/app/cards.js, lead recipient helper and routing tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-4 | restart routing and lead messages | done |
| T7 | Update role rules for results and designer continuity | protocol/app/cards.md and protocol/app/lead.md | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-5 | protocol rules | done |
| T8 | tricky — Guard restart-specific terminal events and account switching | viewer/app/sessions.js and restart queue/lifecycle tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-11 | restart queue and lifecycle tests | done |
| R1 | tricky — Restore ordinary stale-event behavior | viewer/app/sessions.js and restart queue tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-12 | hub, switch and restart queue | done |
| R2 | tricky — Confirm exact retirement before settling | viewer/app/live-restart.js and lifecycle tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-15 | live restart, removal and handoff | done |
| R3 | tricky — Reconcile cancellation during unacknowledged launch | same isolated checkout and owner as R2 | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-15 | live restart, removal and handoff | done |
| R4 | tricky — Check compatibility before first resumed stop dispatch | same isolated checkout and owner as R2 | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-15 | live restart, removal and handoff | done |
| R5 | tricky — Retain the old queue after ownership changes | same isolated checkout and owner as R2 | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-15 | live restart, removal and handoff | done |
| R6 | tricky — Restore this tab's Agents restart result after reload | viewer/pages/agents.js and browser tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-14 | live restart browser cases | done |
| R7 | tricky — Preserve the replacement’s newer failure card | viewer/app/threads.js and restart queue tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-16 | restart queue and handoff | done |
| R8 | tricky — Retain work without suppressing settled liveness | viewer/app lifecycle and sessions, lifecycle tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-18 | restart queue, hub and lifecycle | done |
| R9 | tricky — Recheck ownership before first stop after a newer lead ended | same isolated checkout and owner as R8 | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-18 | restart queue, hub and lifecycle | done |
| R10 | tricky — Keep an unanswered exact stop pending after nonconfirmation | same isolated checkout and owner as R8 | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-18 | restart queue, hub and lifecycle | done |
| R11 | tricky — Restore the multi-repo project-lead startup fixture | viewer/test/multi-repo-projects.test.js | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-19 | multi-repo project tests | done |
| R12 | tricky — Preserve replacement failure cards through late outgoing callbacks | viewer/app/sessions.js and restart queue tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-21 | restart queue and hub | done |
| R13 | tricky — Keep a nonconfirming launch inspection pending | viewer/app/live-restart.js and lifecycle tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-20 | live restart, project removal and handoff | done |
| R14 | tricky — Recheck the selected provider’s effective permission | same isolated checkout and owner as R13 | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-20 | live restart, project removal and handoff | done |
| R15 | tricky — Restore ordinary machine-start and cancellation compatibility | machine/service.js and focused machine tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-23 | Kimi, multi-repo workspace, service and name guard | done |
| R16 | tricky — Stabilize the existing approval card press browser coverage | viewer/test/app-threads.spec.js | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-22 | focused and repeated card press specs | done |
| R17 | tricky — Resolve a superseded tab’s exact restart outcome | Agents projection, page, API contract and focused tests | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-25 | Agents and restart lifecycle, Chromium and Firefox | done |
| R18 | tricky — Revalidate replacement identity after retirement-marker persistence | machine service and focused service test | Standard / gemini / gemini-4-hydrogen | wc-bdae4b20b824-worker-24 | service/name guard and first full-run machine retry | done |

## Log

- Ready check. The viewer and machine services started from the canonical checkout at `2c7f972bc`. The session list answered, Codex login was active, and Codex preflight passed.
- 2026-12-06 — Choice: T6, viewer/app/lead-recipient.js: Use a same-thread recipient helper and a `reopen_designer` enqueue marker; the lead protocol remains the authority for when a live designer has an open assignment.
- 2026-12-06 — T6 accepted (band: self): Re-ran app-restart-routing and app-lead-messages in the worker checkout. All 19 passed. Historical recipients and designer ownership survive routing. T4 still owns delivery-side reopening and child hook reports.
- 2026-12-06 — T7 accepted (band: scout): Protocol rules passed 59/59 and diff check passed. The scout checked the new routing and designer semantics directly; the test suite checks existing protocol rules. No additional implementation choices.
- 2026-12-06 — T1 acceptance found retirement could report success before a concurrent marker write completed or after that write failed. A fresh Standard/high attempt retains the reviewed machine changes and tests retirement durability.
- 2026-12-06 — T2 acceptance rejected separate permission-read and adoption saves, pre-boundary launch intent, and unfiltered machine receipt adoption. A fresh Standard/high attempt fixes those races and exercises exact running identity and replay before acceptance.
- 2026-12-06 — Choice: T1, machine/service.js: Persist scoped restart-context receipts with a start sequence and an end sequence only for forwarded terminal events. Keep ordinary submit sequencing.
- 2026-12-06 — Choice: T1, machine/service.js: Track retired identities in `retired-restarts.json` and share an in-flight retirement save. Keep immediate launch fencing and require disk confirmation before reporting `retired`.
- 2026-12-06 — Choice: T1, machine/service.js: Add the model and restart attempt to the machine session record for exact identity checks at the hub.
- 2026-12-06 — T1 accepted (band: self): Machine service and name guard checks passed 166/166 in my rerun. The two additional fake-service tests cover overlapping retirement writes and retry after the first write fails.
- 2026-12-06 — Choice: T5, docs/guide: Give the Agents control its own guide entry and explain restart holds under the existing Threads actions.
- 2026-12-06 — T5 accepted (band: scout): Protocol rules passed 59/59 and diff check passed. Final integration will remap existing source lines and keep the handoff note focused on export and import advance.
- 2026-12-06 — Choice: T2, viewer/app/live-restart.js: Own durable restart and its redacted outcome in a dedicated module, separate from ordinary connector startup.
- 2026-12-06 — Choice: T2, viewer/app/state.js: Publish intent under the existing settings lock and invoke the prepared request synchronously from the durable-write hook.
- 2026-12-06 — Choice: T2, viewer/app/live-restart.js: Store the public outcome for settled attempts and retain a short history for ended leads. T4 will preserve every replay binding for the current live identity.
- 2026-12-06 — Choice: T2, viewer/app/sessions.js: Share placement and start-body preparation, persist launch confirmation, and hold a reserved session through adoption.
- 2026-12-06 — Choice: T2, viewer/app/routes.js: Accepted live requests use HTTP 200 and the outcome object. Stopped-only restart retains HTTP 201.
- 2026-12-06 — T2 accepted (band: self): Re-ran all seven named viewer suites, 294/294 tests passed. Reviewed the durable launch/adoption checks, live placement proof, permission ordering, and page projection against the Spec. T4 owns remaining queue, held input and same-thread lifecycle integration.
- 2026-12-06 — Choice: T3, Agents details panel: Use inline confirmation and error feedback, and keep a single delayed same-ID retry after polling on a lost response. Track the selected pending replacement so later results honor selection changes.
- 2026-12-06 — Choice: T3, thread composer: Show the queue hold in the existing composer placeholder and queue count.
- 2026-12-06 — T3 accepted (band: self): Re-ran both browser specs in both engines. 398 passed and 28 existing conditional cases skipped. Confirmed the worker commits and an independently green browser rerun.
- 2026-12-06 — T4 acceptance found that the imported stopped-retry branch still concatenated queues and that the scoped context receipt could lose its replay guard when recent sequence evidence aged out. A fresh Standard/high attempt fixes both within the approved queue scope.
- 2026-12-06 — T8 covers two integration paths found while checking T4: a normal first context receipt before a terminal event, and the existing limit handler while adoption is held. These checks stay within the approved Spec.
- 2026-12-06 — Choice: T4, viewer/app/threads.js: Merge matching queue heads by enqueue timestamp, break ties by source queue order, and preserve each queue's recorded order. Apply the merge to previously imported stopped leads, including exact saved lead queues without a session record.
- 2026-12-06 — Choice: T4, viewer/app/sessions.js: Keep matching end evidence while a restart-context receipt is unresolved and set the durable stale floor once its end has been matched.
- 2026-12-06 — Choice: T4, viewer/app/cards.js: Record explicit eligibility on designer messages, with historical starter matching only for entries saved before the marker.
- 2026-12-06 — T4 accepted (band: self): The exact queue and lifecycle rerun passed 209/209. Handoff import, restart and protocol rerun passed 113/113. T8 handles the normal first receipt and pre-adoption switch cases before verification.
- 2026-12-06 — Choice: T8, viewer/app/sessions.js: Save the active restart-context start sequence privately until the first forwarded end and prevent stale replays from changing limit, work or permission state.
- 2026-12-06 — T8 accepted (band: self): Re-ran the exact queue and live lifecycle check, 24/24 passed, and diff check passed. Existing switch suite passed 15/15 in the worker report. Integrated restart/attachment browser subset passed 26/26 while this lane ran.
- 2026-12-06 — Verification 1 found six required fixes. The prescribed hub suite caught four ordinary stale-event regressions missed by T8’s isolated acceptance. The verifier also exercised real viewer and machine routes in both browsers. See REMEDIATION-1.md.
- 2026-12-06 — R1 accepted (band: self): Restored ordinary stale-event metadata, error and limit behavior. A private restart-context event floor preserves the scoped replay guard. Re-ran hub, switch and restart queue tests, 186/186 passed.
- 2026-12-06 — R3 acceptance found a race between the first project-marker read and the later admission read. Retain R2–R5’s passing changes and serialize the in-flight eligibility decision with marker publication before accepting the shared lane.
- 2026-12-06 — R6 accepted (band: self): Persist the tab’s initiated attempt in sessionStorage and recheck only its matching ID after reload. Re-ran 28 live-restart browser tests in Chromium and Firefox. All passed, including other-tab isolation, lost replies and failure recovery after reload.
- 2026-12-06 — R2–R5 accepted (band: self): Require exact retirement confirmation, cancel a permanently ineligible in-flight launch, order maintenance against temporary project-marker publication, recheck compatibility before the first stop, and retain queues when outgoing ownership is lost. Exact lifecycle, removal and handoff rerun passed 51/51.
- 2026-12-06 — Verification 2 passed all prescribed suites and confirmed the first fixes. Four focused probes identified newer failure-card treatment, settled queue liveness, ownership of the first stop, and authentication during an unanswered stop. See REMEDIATION-2.md.
- 2026-12-06 — R7 accepted (band: self): Close only ended leads’ session-specific failure cards and legacy sessionless ended notices. The replacement’s authenticated startup failure card stays open. Restart queue and handoff rerun passed 28/28.
- 2026-12-06 — R10 acceptance found the retry still treated a bare HTTP 409 as conclusive. A machine identity refusal cannot resolve the earlier unanswered stop. Retry of the shared lane keeps the R8 and R9 fixes and tests both refusal statuses.
- 2026-12-06 — Choice: R8, viewer/app/sessions.js: Use a private retained-queue flag separate from an active restart hold, so settled leads are still polled for liveness.
- 2026-12-06 — Choice: R9, viewer/app/live-restart.js: For leads with the same creation timestamp, treat the later-appended identity as newer.
- 2026-12-06 — Choice: R10, viewer/app/live-restart.js: Require an exact machine confirmation after an unanswered stop. Only an explicit initial refusal settles without confirmation.
- 2026-12-06 — R8–R10 accepted (band: self): Lifecycle, restart queue and hub rerun passed 194/194. Both auth and identity refusals on a retry preserve the pending attempt, and a superseded settled lead remains visible to liveness polling.
- 2026-12-06 — Verification 3 passed all prescribed suites and prior remediation checks. The picker caught a normal multi-repo startup fixture failure, and targeted callbacks and hub probes identified three lifecycle gaps. See REMEDIATION-3.md.
- 2026-12-06 — Choice: R11, multi-repo project test: Initialize the real MachineService in isolated temp state and stub only project-folder discovery and launch effects.
- 2026-12-06 — R11 accepted (band: self): Multi-repo project tests passed 44/44 on rerun. The start and restart assertions are intact, including the two-repository checkout and default-branch assertions.
- 2026-12-06 — Choice: R13, viewer/app/live-restart.js: Treat the lifecycle endpoint’s explicit inspect identity conflict as a mismatch and keep nonconfirming observation failures pending.
- 2026-12-06 — Choice: R14, viewer/app/live-restart.js: Capture permission evidence in the existing two-field format from the prepared request, and compare the selected connector’s applicable permission mode in adoption and maintenance.
- 2026-12-06 — R13–R14 accepted (band: self): Lifecycle, removal and handoff rerun passed 56/56. Independent HTTP reproductions recovered the same exact replacement after lost launch reply and inspect authentication failure, and adopted a Codex replacement after the unrelated Claude setting changed.
- 2026-12-06 — Choice: R12, viewer/app/sessions.js: Use the callback session for session-bound failure cards, and the existing current-live-lead helper for sessionless legacy cards.
- 2026-12-06 — R12 accepted (band: self): Restart queue and hub rerun passed 174/174. The independent HTTP probe confirmed the late end from the stopped original kept the replacement’s pre-adoption failure card open.
- 2026-12-06 — Verification 4 passed the prescribed commands, picker commands and real API probes. The required full run then identified ordinary machine-start and fixture regressions. The package-polling assertion reproduced exactly at the comparison commit. The Firefox card press timeout did not reproduce in the six focused baseline runs and also goes to remediation. See REMEDIATION-4.md.
- 2026-12-06 — Choice: R16, app-threads browser test: Wait for the preceding response and refresh between sequential card clicks, and require the question’s saved choice to render. Keep the original request payload assertions.
- 2026-12-06 — R16 accepted (band: self): The focused case passed all four Chromium and Firefox viewport combinations. Twelve further Firefox desktop runs with six workers passed.
- 2026-12-06 — Choice: R15, machine/service.js: Reserve exact duplicate-start matching for restart-tagged incarnations and check retirement before generic cancellation. Preserve metadata for in-flight ordinary leads so the exact stop path can still validate identity.
- 2026-12-06 — Choice: R15, Kimi tests: Supply the tracked start metadata map to each affected partial-machine fixture while preserving its existing setup and assertions.
- 2026-12-06 — R15 accepted (band: self): All 82 Kimi and multi-repo tests and all 167 service and name guard tests passed on rerun. The added regression releases the launch gate during cleanup.
- 2026-12-06 — Verification 5 passed every prescribed, picker and full-run retry command. The isolated browser and machine checks found a superseded tab outcome and an exact retirement mismatch during marker persistence. See REMEDIATION-5.md.
- 2026-12-06 — Choice: R18, machine/service.js: Use the exact lifecycle identity check again after durable retirement save and preserve the original fence when a different incarnation appears.
- 2026-12-06 — R18 accepted (band: self): Machine service/name guard passed 168/168 and ordinary Kimi and multi-repo passed 82/82. The original isolated HTTP race now returns identity refusal while the different launch succeeds and the original fence is durable.
- 2026-12-06 — Choice: R17, Agents projection: Include retained, redacted restart outcomes so a tab can match its own attempt through the existing poll.
- 2026-12-06 — Choice: R17, Agents error panel: Keep the initiating failure visible. Offer stopped-lead recovery when the projected lead is no longer live.
- 2026-12-06 — R17 accepted (band: self): All 43 Agents and lifecycle tests and 32 Chromium and Firefox live restart cases passed on rerun. The real two-tab API probe confirmed that the first tab cleared pending on its own history outcome with no extra POST.
