---
slug: project-lead-thread-updates
status: verifying
created: 2026-12-13
---

# Follow thread updates as they happen

**Idea** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning. | This feature supplies updates for the next package part. | user |
| D2 | Confirm the scope in IDEA.md. | Following and update delivery are the first package part. | user |
| D3 | Save typed update facts on the source thread and follow and delivery state on the project-lead conversation. Reuse the existing delivery queue. | The source can save an update with the change that produced it. The conversation keeps one follow list and survives replacement lead sessions. | defaulted |
| D4 | On first follow, include still-open decisions and blockers, then deliver new qualifying events. | The project lead learns what needs attention immediately and avoids replaying closed history. | defaulted |
| D5 | Let an update wake an idle lead and use one bounded recovery attempt after an unexpected end. Respect explicit stops, disabled settings and machine or account holds. | Updates should arrive without a new chat message. Deliberate stops and failed recovery have a durable place to hold pending work. | defaulted |
| D6 | Keep project-lead chat quiet. | Followed updates reach the project lead in the background. Collin can ask for a recap when wanted. | user |
| D7 | Approve the followed-thread mockups. | Use the approved phone and desktop screens for the list. | user |
| D8 | Keep background recovery silent and preserve open decisions. | A followed update must not displace work already waiting on Collin. | review-round-1 |
| D9 | Let the project lead read recent follow facts after restart. | A recap can cover resolved blockers and delivered updates without adding chat entries. | review-round-1 |
| D10 | Deliver on both enrolled and legacy inputs, with the same authority boundary. | Provider changes must not strand follows, and a lost response must not duplicate a delivered update. | review-round-1 |
| D11 | Keep user messages separate from a follow-update turn. | Send now must preserve the user message and its authority and visibility. | review-round-1 |
| D12 | Confirm legacy delivery from matching input evidence. | Sending keys or receiving an acknowledgement without input evidence can leave an update unconsumed. | review-round-2 |
| D13 | Let queued user chat recover from an uncertain update after the original session is fenced. | A background update should not strand a user's message or inherit its authority. | review-round-2 |
| D14 | Apply the same no-retraction rule to every update-triggered restart, even with queued user mail. | The recovery trigger is the background update. An ordinary chat message does not revoke the user's open decisions. | review-round-3 |
| D15 | Keep going with the current recovery plan (card `3571ddb7-43e5-4847-be76-c0b6d935c100`, Round 3). | Continue review with the current scope. | user |
| D16 | Give follow-update recovery its own internal restart option. | It preserves pending decisions, leaves other restart callers alone, and lets the replacement take queued chat through ordinary delivery. | review-round-4 |
| D17 | Move pending user card answers to the replacement during follow-update recovery. | Closing a card in the UI must not discard the decision the user already made. | review-round-5 |
| D18 | Let a queued card answer trigger the same guarded recovery as a chat message. | A saved user decision can be the only input waiting. It must not wait for a separate message. | review-round-6 |
| D19 | Split automatic recovery of an uncertain update into a dependent follow-up (cards `566c28ad-b08f-4162-8c9b-c165f467bcf4` and `ce167537-7cb1-43ea-89a8-86f92f720cd7`). | Keep the safe recovery path here behind Resume chat. Supersedes the automatic trigger in D13 and D18. | user |
| D20 | Use the existing delivery status area for Resume chat. | One status line and button fit the existing layouts, so the approved mockups need no revision. | defaulted |
| D21 | Persist ownership of a Resume chat operation through replacement and queue handoff. | If Wheelchair restarts halfway through, ordinary chat can keep queuing without closing open decisions or losing their answers. | review-round-7 |

D7 approval question `9e2aebe3-5a23-4f2d-bd08-9858125a0a01`, group `ga-c6460f19-8384-478a-b6ae-b3c2581fc8f0`, version `gv-0c0962be-8635-4bf3-ae8f-093af34211b4`. Ordered files below.

| ID | Path | Title | Width | Height |
|---|---|---|---|---|
| `8ddd26a0-fd74-41e2-8b18-bcad9bbd59d7` | `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-chat.html` | Project lead chat — followed threads control | 390 | 844 |
| `d8d733f1-fb19-4540-892d-6bd4de346177` | `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-empty.html` | Project lead chat — empty followed list | 390 | 844 |
| `9594be26-de3d-4f10-bd52-7c9ae96f512b` | `docs/plans/project-lead-thread-updates/artifacts/mockup-desktop-list.html` | Project lead conversation — followed threads | 1280 | 800 |

## Spec

### Settled scope

- Follow and unfollow specific threads through the project lead, within its own project.
- Deliver questions that need an answer, blockers, and completion when they occur. Retain subscriptions and updates pending delivery across restarts.
- Give Collin a place to see which threads are followed. Project-lead chat shows no automatic entries or unread indicators for followed updates. Collin can ask the project lead for a recap and open a source thread for details.
- Update the relevant user guide page and its index for the new behavior.

### Follow actions and project scope

- Add `project-lead follow <thread>`, `unfollow <thread>`, and `follows` through the existing project-lead command and route. A follow starts on the user's instruction in project-lead chat. Repeated follow or unfollow of the current state returns the committed membership without a duplicate change. Bind stale retries to their operation or expected generation so they cannot change a later follow.
- Resolve both ends through the existing project-lead extension points, using canonical machine plus normalized project identity, including the multi-repo group key. Validate at action, intake, and reservation time. Exclude special conversations, unopened stubs, archived threads and threads frozen by handoff. Individual member repositories do not inherit the group's subscriptions.
- Write a generation and baseline to the project-lead conversation from the same committed source snapshot. Include decisions and blockers still open at that point. A later source change is eligible even if it commits before the destination baseline is saved. A new generation after unfollow uses a fresh baseline. Earlier closed decisions and earlier completions stay out of the new follow.
- Unfollow cancels that generation's unreserved updates. A reservation already made can settle for its old generation. After unfollow, query uncertain admissions and cancel work proven unsent without resubmitting. Archive, a completed handoff, deletion, and a change of project retire the follow and cancel its unreserved updates. Pause during an in-flight handoff and resume on abort. A locally imported thread can be followed as a new identity.

### What produces an update

- Capture transitions into a question or other app-recognized decision that needs the user, a new needs card or actionable lead blocker (failed start, permission, sign-in, usage hold, or actionable ended or failed lead), and accepted completion. Reuse existing open/closed and blocker classification where it matches. Record thread Done, canonical merge success, and live package completion for a followed package. Denote merge later as a distinct milestone when Done was already reported. Collapse Done already known merged in the same write into the merge milestone. Ignore restored or imported completion history.
- Store structured facts with durable identities for card, completion, and recurring blocker episodes, ordered by a source-local sequence. Collapse repeat observations and overlapping signals for the same blocker. A blocker that clears and recurs produces a new fact. Chat, progress, worker results, terminal text, and unrelated session changes never trigger updates. Follow behavior works with the personal assistant turned off.
- When a queued update's decision or blocker has since cleared, describe it as an earlier event that no longer needs attention. Use only server-chosen labels and validated IDs. Detailed reads remain available through the scoped thread action.

### Save, deliver, and recover

- Save source facts atomically with the thread change through both hub writes. Preserve the journal across stale full saves. Schedule reconciliation after the write, outside thread and settings locks. Reconcile from disk at hub startup, on relevant writes and ready or restart transitions, and on bounded background retry. Keep pending updates regardless of age. Compact source facts only with durable proof they are outside every active intake range.
- Under the destination thread lock, copy newly eligible facts into pending records and advance the observed-through cursor in the same save. Deduplicate by project-lead conversation, source, follow generation, and fact identity. Preserve each source's event order. After a crash, reconstruct from disk and reuse the same identifiers.
- Deliver through the existing idle-only queue after already queued user work. Reserve each update once with a recorded attempt identity before calling the machine. Honor ready, typing, permission, usage, and transport holds. Keep the update pending until positive admission evidence ties it to the matching attempt. Settle that attempt and remove its queue entry atomically from the destination record. A missing reply triggers receipt reconciliation with the same attempt. A fresh session may try delivery once there is evidence the old attempt was never admitted. Retain an uncertain legacy attempt without resubmitting if the evidence is inconclusive.
- Wake a live idle lead for an update. For an eligible lead that ended unexpectedly, use one recovery attempt through the existing start machinery, persisted before calling the machine. A failed or interrupted attempt leaves updates pending for a manual restart or existing user-message recovery. Explicit stop, disabled project leads, disconnected machine, or unavailable project prevents automatic starts. Keep pending updates for recoverable holds and drain after the lead becomes ready. A new update does not clear a stop or keep retrying a failed automatic start. Use a dedicated internal follow-update recovery option in the existing project-lead restart path. Apply it when an update wakes an unexpectedly ended lead or when Collin selects Resume chat after an uncertain update. Preserve unanswered question and needs cards that require a user decision, and transfer ordinary queued input in order, including undelivered user answers to the project lead’s own question and needs cards. For this restart option, move those notifications with their original queue IDs and saved decision provenance. Include the saved question or needs text, relevant choice, and answer so the fresh lead can use the exact decision with the same authority it had before recovery. Keep ordinary session and receipt guards: do not replay admitted notifications or move uncertain submissions until there is proof of no effect. Keep the answered card closed and avoid a second visible copy of the choice. Other restart paths keep their existing queue rules. The replacement starts with its ordinary project-lead role instructions. This option neither sends a restart context entry nor sets the delayed divider flag `silent_wake`. Once the replacement and transferred queue are saved, schedule the ordinary idle-only queue wake outside the thread lock for a ready replacement. If startup is still waiting, the normal ready path drains the saved queue once ready. A failed update-triggered start stays in non-chat start or retry status. Leave the existing `silent: true` auto-group path and user-requested restart behavior intact.
- Save update provenance on the queue item and its submission. A trusted app-created update is informational. Hide its agent input and reply in user chat, and exclude its queue entries from user counts and user queue actions. Deny state-changing project-lead actions and cards in the update turn, including delayed replay and a still-uncertain submit. The next actual user turn retains its existing authority. Keep project and privilege checks on all routes. Keep updates pending for running sessions that lack the updated role or a compatible machine version until safe delivery is possible.
- While an update has a reserved, active, or uncertain turn on the target, suppress Send now on the full project-lead page and decline the server-side action before reordering or marking the user's queued message. The message remains visible and queued. The next user message runs as its own ordinary turn once matching turn-end evidence arrives or the old session is confirmed ended and its admission status is reconciled or held. Never pass unresolved authority state to a different user turn or treat queued user text as part of an update.
- Support legacy connectors including Pi/OpenRouter through the existing idle-only machine submit path without receipt enrollment. Bind a durable update submit ID to the session instance before paste through both transport paths. Reuse the existing legacy submit-status route or extend its persisted attempt record narrowly to track these app entries. For both paths, count delivery only when the matching machine input receipt proves consumption or a bound connector transcript records the submitted update as actual input. For legacy connectors use provider evidence from the bound session transcript after the saved submit baseline, matching the server-generated attempt marker and exact submitted update. A keypress, successful transport response, inconclusive verifier, or unrelated turn event is insufficient. Persist positive evidence so a lost response can be reconciled. Recover the attempt after machine restart and pin unresolved attempts to the originating session. Retry only on definite no effect with the same attempt or after retiring a proven-unsent attempt. A missing legacy receipt is ambiguity unless the machine proves no effect. Keep uncertain work pending and visible in follow delivery status without retrying on a new session. Detect incompatible old machine versions before submit and show a paused reason in the follow result and follow status, independent of provider.
- Reconcile uncertain updates in the background. If one remains uncertain after ordinary reconciliation, use the existing non-chat delivery status area for a short explanation and a **Resume chat** button on the popup and full conversation, including when there are zero queued user inputs. Preserve user chat and card answers queued during the hold. Enqueueing either does not restart the lead. Resume chat rechecks the same attempt and does nothing destructive if it has already settled. If still uncertain, save a conversation-level recovery operation keyed to the exact original session and update attempt before requesting its stop. Coalesce repeated presses. Make the operation the owner of stop, replacement and queue handoff until the replacement identity and transferred queue are committed together. Use existing start attempt identity to reconcile a crash or lost start reply before attempting another start. A fresh hub reads the operation and resumes or offers retry on that same operation. If reliable evidence resolves the uncertainty before the stop request, cancel the pending stop. If the update was consumed, let its turn settle. If it had no effect, release the cleared admission hold and allow ordinary delivery on the existing lead. After the stop request, finishing that recovery still belongs to the operation even if late evidence settles the update. During this window both chat and card answers enter the durable recovery queue in order, including when there is no live session. Do not use the ordinary no-live-lead restart or its card filtering until the operation completes. Confirm the original session ended before starting the replacement. Honor typing, permission, explicit stop, and machine availability holds. Keep the attempt and authority fence on the old session for delayed evidence. Once it is confirmed ended, detach the unresolved private update from admission on the replacement, keeping it pending for reconciliation and available to recaps. Deliver queued messages and card answers in order with their usual authority before new background updates. Keep an actionable retry status if stopping or starting fails. This recovery is specific to an uncertain private update and does not relax admission for unresolved user input.
- Provide a read-only project-lead action that returns recent qualifying facts by source from the current follow generation, including delivered updates and their current open or cleared state when applicable. Apply the same scope rules as follow. Preserve at least the latest 50 facts per active followed thread, plus all pending facts, independently of source compaction or conversation restart. Use stable per-source order and expose a truncated indicator when more facts existed. The project lead uses this action for user-requested recaps and reads the source thread for detail. This is a bounded recent history of follow activity.

### Update delivery

```mermaid
flowchart TD
  A["A followed thread has a question, blocker, or completion"] --> B["Save the change and queue the update"]
  B --> C["Send when the project lead is ready"]
  C --> D{"Can we confirm the lead received it?"}
  D -- Yes --> E["Record delivery without adding it to chat"]
  D -- Still uncertain --> F["Keep the update pending and show Resume chat"]
  F -- Resume chat pressed --> G["Recheck the original delivery"]
  G -- Uncertainty cleared --> H["Continue on the current lead"]
  G -- Still uncertain --> I["Confirm the old lead stopped before starting a replacement"]
  I --> J["Deliver saved messages and card answers on the replacement"]
```

### Followed threads list

- Make Following available in the project-lead popup and full project-lead conversation. Show a project-scoped list of active follows, with each source thread's current title and a link to open it. Show a distinct loaded-empty state and allow the user to retry a failed load. Reading the list does not start a session. Following and unfollowing in chat should be visible the next time the list is opened or refreshed. Use the approved layouts and ordinary accessible button, link, focus, and overlay behavior.

### Mockups

| Path | Screen/state | Size |
|---|---|---|
| `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-chat.html` | Project-lead popup with Following control | 390 × 844 |
| `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-empty.html` | Project-lead popup with empty list | 390 × 844 |
| `docs/plans/project-lead-thread-updates/artifacts/mockup-desktop-list.html` | Full project-lead conversation with populated list | 1280 × 800 |

### Focused verification

- `npm --prefix viewer test -- test/project-lead.test.js test/assistant.test.js test/protocol-rules.test.js test/app-message-start-core.test.js test/app-message-start.test.js test/app-idle-backstop.test.js test/app-durable-delivery-admission.test.js`. Exercise current and new facts, assistant off, project identity, durable intake and receipt paths, user queue ordering, recovery with and without a restart, unfollow races, silent follow recovery preserving an open decision with and without queued chat on ready and slot-waiting replacements, the absence of a deferred restart divider, the existing auto-group restart contract, recap after restart, and update-turn authority. Interrupt recovery after confirming the stop and before queue transfer. While the hub is back and no replacement is ready, submit user input and deliver late evidence for the old update. Verify the same protected recovery completes, open cards remain answerable, and queued chat and decisions arrive once. Exercise queued chat and a saved card choice or typed answer while delivery is uncertain. Confirm that only Resume chat starts safe recovery, and that the replacement receives the original inputs once in queue order with their card context.
- `bash machine/test/run.sh machine/test/project-lead.test.js machine/test/lead-input.test.js machine/test/name-guard.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js`. Exercise the authenticated relay, supported receipt paths and ambiguous fallback, dropped replies, delayed replay, matching Pi transcript evidence versus an acknowledgement alone, and safe session replacement when Collin presses Resume chat after an uncertain update, with and without queued user input.
- `npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js test/app-project-lead.spec.js test/app-message-start.spec.js test/app-send-now.spec.js`. Cover the agreed entry points, list load and reload, links, empty state, the absence of automatic chat entries and unread indicators, Send now while an update turn is active, and Resume chat in the non-chat status of both surfaces.
- Update `protocol/app/project-lead.md` and marker guidance in `protocol/app/cards.md` as needed. Update `docs/guide/assistant-and-project-lead.md`, its index, and guide source references affected by moved lines.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Send a user message while a follow update is restarting the project lead. The replacement processes the message once as an ordinary user turn after it is ready. An open decision stays answerable, and recovery adds no restart divider or unread indicator. | review-round-4 |
| C2 | In both project-lead views, leave an uncertain update with zero queued user inputs. Resume chat is visible and can recover chat without first sending a message or answering a card. | review-round-7 |
| C3 | Let the machine start the replacement, lose the reply, and restart the hub before queue transfer. Recovery adopts the one existing replacement, keeps open decisions answerable, and delivers queued chat and card answers once in order. | review-round-8 |

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `ef6ddb95242e1b792d1db2cc0489395d19b5b059`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Background restart can retract open questions or add a visible restart entry (threads.js:687–703). | upheld | Define silent recovery and open decision preservation. |
| Intent | major | The recap has no durable query for delivered facts, including cleared blockers (assistant-actions.js:65–69,94–109). | upheld | Keep a bounded recent fact history and a scoped recap read. |
| Intent | major | Legacy providers lack an explicit supported delivery or paused outcome (lead-input.js:49–58,400–403). | upheld | Specify how legacy submit works and surface compatibility or uncertain status. |
| Intent | minor | Add the name-guard test selected for viewer app and page changes (test-support/test-map.json:260–272). | upheld | Add the name-guard check. |
| Mechanics | major | Send now can place user text inside an update turn (sessions.js:2824–2860). | upheld | Decline Send now without queue changes while an update owns the turn. |
| Mechanics | major | Normal automatic restart would expose a chat entry and close decisions (threads.js:688–703). | declined | Duplicates the upheld intent finding about update-only recovery. |
| Mechanics | minor | The focused browser command omits the full-thread project-lead spec (app-project-lead.spec.js:3–5). | upheld | Run both browser specs. |

### Round 2 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `e162856d41b195f04cbc5cbdd3c9360173ab721f`. **Outcome:** unclean.

**Changed since Round 1:** Silent recovery and decision preservation, durable recap reads, explicit legacy delivery and status, separation of Send now and update turns, and focused test coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Legacy acknowledgement can occur without input consumption (machine/service.js:4095–4105,4212–4240). | upheld | Require positive input evidence tied to the exact submission. |
| Intent | major | An uncertain update can block queued user chat indefinitely (lead-input.js:846–859). | upheld | Recover queued user chat after the original session is confirmed ended. Keep the private update pending. |
| Intent | minor | Include the test picker's focused queue regression paths (test-support/test-map.json:38–50). | upheld | Add the focused machine, app-queue and browser commands. |

### Round 3 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `3f9f36ff9eaf810f71d5eaf08a6430737f495480`. **Outcome:** unclean.

**Changed since Round 2:** Positive evidence of matching update consumption, recovery of user chat after an uncertain private submission, and targeted admission and Send now regressions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Recovery after a user message queues behind an uncertain update can retract open decisions (threads.js:688–692). | upheld | Apply the same silent recovery policy to both background restart paths. |

### Round 4 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `133ce9f36e08f8f55f80e2399e7d1950a97f286c`. **Outcome:** unclean.

**Changed since Round 3:** One silent recovery rule preserves open decisions and keeps restart messages private when a follow update triggers restart, including when user chat is queued. Focused verification covers both queue states.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Exercise a user message that arrives during update-triggered restart against the preserved card and chat behavior (routes.js:1411, project-lead.test.js:897). | check-once-built | C1. |
| Mechanics | major | Reusing the silent restart option as specified changes auto-group behavior with queued user input (threads.js:700–703, project-lead.test.js:851–874). | upheld | Scope suppression to an internal option for follow updates. |
| Mechanics | major | The silent path does not deliver queued messages on a ready lead, and the existing restart context would become visible (threads.js:700–703, routes.js:1411–1414). | upheld | Omit the restart context and explicitly wake the saved queue after the lock is released. |

### Round 5 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `74370c8c7d96c1e2c5c627706c0e1424f4233d6e`. **Outcome:** unclean.

**Changed since Round 4:** Dedicated follow recovery option. Keeps existing caller behavior, omits restart context and delayed divider, and schedules ordinary queue wake for ready or slot-waiting replacements.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Follow-update recovery can close a card and lose its queued answer before a replacement sees it (threads.js:456–478,1294–1325). | upheld | Move pending card decisions with their context under the follow-specific restart option. |

### Round 6 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `acd23141ba6a7453a25e64bbe1390b8518d9a8a7`. **Outcome:** unclean.

**Changed since Round 5:** Move pending user card decisions with their original queue and card context specifically on follow-update recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A queued card answer alone cannot trigger recovery past an uncertain follow update (threads.js:1294,1325). | upheld | Wake the same guarded recovery after saving either type of real user input. |

### Round 7 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `00b7be57a793bfe07a9f92953f6d7ad124e0e5cb`. **Outcome:** unclean.

**Changed since Round 6:** Split automatic recovery after an uncertain update into a dependent follow-up. Retain guarded Resume chat on both current chat surfaces. Keep pending work and decisions while delivery reconciles.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Losing recovery ownership between stopping and committing replacement can route chat into the incompatible ordinary restart (routes.js:1405–1410; threads.js:456–461,688–692). | upheld | Persist operation ownership through the commit and accept new user input through its protected queue. |
| Intent | minor | Show and exercise Resume chat with zero queued user inputs (thread.js:5585–5590). | check-once-built | C2. |
| Intent | minor | Make the focused machine test describe the approved manual trigger (PLAN.md:84,101–102). | upheld | Name Resume chat in the machine test and exercise both queue states. |

### Round 8 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `893a9649f540a8d9153be5b910c3f2fe787b21a5`. **Outcome:** clean.

**Changed since Round 7:** Persist recovery ownership through confirmed stop, replacement and queue transfer, including late settlement and zero queued input. Use the manual trigger in focused checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Definite no-effect evidence before stop should cancel pending recovery as consumption evidence does (PLAN.md:84–85). | upheld | Cancel the planned stop before dispatch on either positive evidence or definite no effect. |
| Intent | minor | Check once built: a replacement that started before its reply was lost should be adopted once (machine/service.js:2046–2055,2065–2077). | check-once-built | C3. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Capture, scope and retain followed-thread facts and reconcile intake (tricky) | viewer/app/project-follow.js, state.js, hub.js, project-lead-actions.js, viewer/test/app-project-follow.test.js | standard high gemini / gemini-4-hydrogen | wc-20356466d8cb-worker-6 | Viewer follow storage and action tests | done |
| T2 | Prove enrolled and legacy input consumption and enforce machine-side authority (tricky) | machine/, connectors/ if needed, viewer/app/wc.js | standard high gemini / gemini-4-hydrogen | wc-20356466d8cb-worker-7 | Spec machine command | done |
| T3 | Deliver through the hub queue and preserve user input through Resume chat (tricky) | viewer/app queue, delivery and visibility modules, connector chat projection and hub queue tests | standard xhigh gemini / gemini-4-hydrogen | wc-20356466d8cb-worker-11 | Spec viewer queue checks | done |
| T4 | Build Following and Resume chat on both surfaces and update guidance (tricky) | viewer/pages/, focused browser specs, protocol/app project-lead and cards, docs/guide/ | standard high gemini / gemini-4-hydrogen | wc-20356466d8cb-worker-9 | Spec browser command, protocol rules, C2 and the three approved mockups | done |
| T5 | Preserve saved inputs and recovery ownership through replacement (tricky) | viewer/app/project-follow-recovery.js, threads.js, routes.js, project-lead.js, API.md and viewer project-lead tests | standard xhigh gemini / gemini-4-hydrogen | wc-20356466d8cb-worker-12 | Spec viewer recovery checks, C1 and C3 | done |
| T6 | Preserve follow membership through recoverable holds (tricky) | viewer/app/project-follow.js, its tests, and protocol/app/project-lead.md | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-15 | Follow storage and scope checks | done |
| T7 | Cancel confirmed-unsent work after unfollow (tricky) | viewer/app/project-follow-delivery.js and delivery tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-16 | Follow delivery and queue checks | done |
| T8 | Wait for positive consumption of an enrolled follow update (tricky) | machine/lib/lead-input.js, connector evidence if needed, and machine tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-17 | Machine enrolled and ordinary receipt tests | done |
| T9 | Preserve recovery when a replacement stops before handoff (tricky) | viewer/app/project-follow-recovery.js and its tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-18 | C3 and exact stopped-replay checks | done |
| T10 | Match the approved mobile empty-list spacing (tricky) | viewer/pages/assistant-popup.css, popup markup if needed, and comparison | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-19 | Mobile popup checks and phone mockup | done |
| T11 | Unblock ordinary input behind a known buffered update (tricky) | viewer/app/project-follow-delivery.js, sessions.js if needed, and delivery tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-20 | Follow delivery and durable admission | done |
| T12 | Settle the exact discarded enrolled receipt (tricky) | machine/lib/lead-input.js and machine receipt tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-21 | Machine receipt proof and exact Spec | done |
| T13 | Scope targeted and unfiltered follow history identically (tricky) | viewer/app/project-follow.js and source/history tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-22 | Follow storage, recap and protocol | done |
| T14 | Match the approved populated desktop list spacing (tricky) | viewer/pages/thread.css, full conversation markup if needed, and comparison | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-23 | Project lead browser and desktop mockup | done |
| T15 | Settle linked discards on the first receipt scan (tricky) | machine/lib/lead-input.js and enrolled receipt tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-24 | Machine Spec and first-scan guarded stop proof | done |
| T16 | Release ordinary chat after an exact unsent initial submit (tricky) | viewer/app/project-follow-delivery.js and its test | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-25 | Viewer delivery and authenticated initial POST | done |
| T17 | Keep rejected discard evidence uncertain during initial submit (tricky) | machine/lib/lead-input.js and machine/test/lead-input.test.js | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-26 | Exact machine Spec and malformed initial POST | done |
| T18 | Bind Claude discard rows to the exact session (tricky) | connectors/claude/machine.js and connector tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-27 | Exact machine Spec and connector session binding | done |
| T19 | Update shifted guide source citations (tricky) | docs/guide source references | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-28 | Compare cited source contents with the pre-change revisions and audit links | done |
| T20 | Bind the remaining machine guide citations to their exact source (tricky) | docs/guide/handoffs.md and projects-and-tools.md | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-29 | Semantic machine citation audit and whole-guide link check | done |
| T21 | Keep follow reconciliation on the indexed hot path (tricky) | viewer/app/project-follow.js, thread-work.js, hub.js and router | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-30 | Viewer archive read regressions, follow integration and startup replay | done |
| T22 | Preserve paused memberships across repeated Follow (tricky) | viewer/app/project-follow.js and follow action tests | standard high gpt / gpt-6.1-terra | wc-20356466d8cb-worker-31 | Exact reconnect, handoff abort and operation replay checks | done |

## Log

Review check-in after Round 3. Ask whether to keep going with the plan or talk through automatic recovery before proceeding. This is the third unclean round since the mockup decision. Background recovery after unexpected exit and recovery of user chat after uncertain submission have different triggers. The latter had major findings in Rounds 2 and 3, so no single separable part drew major findings in all three rounds.

Review check-in card: `3571ddb7-43e5-4847-be76-c0b6d935c100` (Round 3), answered Keep going (D15).


Split approved after Round 6. Dependent stub handoff complete on card `f8ef3d46-a403-4a63-914d-f04dd4123f29`. Rounds 4 through 6 exposed problems with using automatic restart to recover queued user input after uncertain background delivery. Offer to keep that automatic restart in this thread, or split it into the dependent follow-up below. If split, retain the existing live wake, unexpected-exit recovery, and durable pending updates here. An uncertain private submission shows a Resume chat action that uses confirmed-stop recovery and preserves queued input and open decisions. The automated trigger on queued user input moves to the child.

Frozen split scope: `{"title":"Recover chat automatically when a followed update gets stuck","summary":"Build on Follow thread updates as they happen (thread 20356466d8cb, docs/plans/project-lead-thread-updates/PLAN.md). When the app cannot confirm whether a background update reached the project lead, let a queued chat message or card answer trigger one safe restart so the user can continue without pressing Resume chat. Preserve open questions, queued messages and answers, and the unresolved update. Confirm the old session ended before continuing on the replacement. Keep recovery out of chat and honor manual stops.","depends_on_parent":true,"group":"80f5b7ba"}`

Split decision card: `566c28ad-b08f-4162-8c9b-c165f467bcf4` (Round 6). Confirmation card: `ce167537-7cb1-43ea-89a8-86f92f720cd7`.

Build readiness checked after plan review. Hub and local machine service answered the session query. Both services are active, Codex is available locally, and Codex preflight passed. The app rechecks machine version and sign-in when Start building is pressed.

- 2026-12-13 — T1 acceptance found that source compaction could race the baseline commit, action retries could change a later generation, and update labels included card text. The replacement brief also makes reservation and settlement atomic with the delivery queue. Retry at standard/high after the initial standard/medium attempt.

- 2026-12-13 — T2 acceptance found an enrolled route mismatch, missing response identity on a legacy POST, a legacy claim stranded by a pane error, and closure on an unrelated turn end. Retry through the existing submit paths at standard/high. The separate name-guard failure reproduced at comparison commit 16bca475165285b189c210b9c828c1637c15b5fe.

- 2026-12-13 — T5 held for the intake and delivery interfaces before changing files. The replacement brief supplies the exact signatures and ownership boundary, plus the existing start-replay and stop-proof seams. Retry at standard/high.

- 2026-12-13 — T4 acceptance reproduced the focused tests (119 browser and 79 protocol). Review found that opening the list tried to focus the disabled Refresh button, and switching away from the open popup could clear the list without invalidating its render signature. Retry at standard/high for focus, switch, and matching phone capture.

- 2026-12-13 — T3 waited on interfaces with work in the checkout. Review also found receipt acceptance without exact identity and raw connector chat that could show the private turn. The replacement brief settles the contracts and exercises both gaps. Retry at standard/high.

- 2026-12-13 — T1 accepted (band: self): retested 157 of 157 passing at 94dbd3067, including 13 follow tests. Confirmed fixed labels, lock-held intake mutations, compaction ordering, current generation, and legacy/destination scope changes. The integrated build will exercise the machine and delivery hooks.
- 2026-12-13 — Choice: T1, follow state: Store private journals, subscriptions and pending records in thread state with explicit authorization for follow-state writes.
- 2026-12-13 — Choice: T1, pending records: Key pending by source, generation and fact, and retain the latest 50 settled facts per follow plus pending.
- 2026-12-13 — Choice: T1, journal cleanup: Check compaction above 100 retained source facts, subject to durable cursor proof.
- 2026-12-13 — Choice: T1, recap reads: Return grouped recent facts with title, generation, status, truncation and current open state.
- 2026-12-13 — Choice: T1, queue integration: Expose lock-held reserve, uncertainty, settlement and current open state helpers for a single destination save.
- 2026-12-13 — Choice: T1, compaction ordering: Serialize first-follow baseline capture and source compaction with a per-source gate.
- 2026-12-13 — Choice: T1, replay tracking: Key the operation ledger by operation ID, with an optional expected generation. Integration will retain operation keys across later changes to preserve the stale-retry guarantee.
- 2026-12-13 — Choice: T1, fact labels: Map recognized decision and blocker types to fixed labels and validate wire IDs.
- 2026-12-13 — Choice: T1, project-lead action replies: Use the read-only action allowlist, operation/generation aliases and a paused delivery reason.

- 2026-12-13 — T4 accepted (band: self): reviewed the focus and conversation-switch fixes and reran 126 browser and 79 protocol checks at 108a00836. C2 passed in both views with zero queued inputs. Compared the three approved dimensions and enrolled comparison evidence.
- 2026-12-13 — Choice: T4, status projection: Support the thread and chat delivery status shapes on both surfaces.
- 2026-12-13 — Choice: T4, list controls: Include a Refresh action and reload the list on open.
- 2026-12-13 — Choice: T4, keyboard focus: Focus Close during initial loading and restore a matching overlay control after reload.
- 2026-12-13 — Choice: T4, popup state: Close the followed list when switching conversations or leaving the popup so it reopens with current data.
- 2026-12-13 — Choice: T4, Escape: Close the open list and focus its toggle.
- 2026-12-13 — Choice: T4, mockup comparison: Preserved the project-specific title and avatar and existing desktop sidebar and navigation. Compared the feature controls and content at the agreed sizes.

- 2026-12-13 — T3 corrected exact receipt identity and transcript privacy and passed 73 independent checks. Review found raw source titles in the prompt, a lost receipt lookup that could keep a persisted reservation out of Resume chat, and a generic legacy end that could release the private turn. Retry the narrow fixes at standard/xhigh.

- 2026-12-13 — T2 accepted (band: self): reran the machine Spec command at 6a262a3b9. It passed 90 checks, with the same name-guard test and error already present at 16bca475165285b189c210b9c828c1637c15b5fe. Confirmed existing enrolled and legacy entry points, exact response identity, matchable Pi transcript completion, and relay authority.
- 2026-12-13 — Choice: T2, legacy attempt retention: Preserve bound transcript proof in private follow-update custody, including short-lived payload until the attempt can settle.
- 2026-12-13 — Choice: T2, operation identity: Generate a stable operation UUID for a single follow/unfollow request and use the canonical generation field.

- 2026-12-13 — T5 review found that the fake machine accepted a numeric replacement attempt that the production service rejects, and a persisted stop intent could outlive a hub restart before any machine request. Added an exact machine recovery stop with a durable admission boundary and a focused test. Retry T5 at standard/xhigh on a fresh branch with the previous code and the settled machine contract.

- 2026-12-13 — T3 accepted (band: self): reran 76 isolated viewer checks at 55dcaaa32. The integrated probe found repeated holds saving forever and wrote fixture state without the real authorizer. The integrated fixes persist holds once, probe compatibility in follow results, and verify real intake and idle wake. All 26 combined source and delivery tests passed after correction.
- 2026-12-13 — Choice: T3, focused test seams: Use the production follow transaction and a narrow injected intake seam for controlled reservation tests.
- 2026-12-13 — Choice: T3, queue integration: Add an unreserved wake entry and reserve one eligible fact in the same save as its attempted queue entry.
- 2026-12-13 — Choice: T3, transcript projection: Use a trusted payload digest for the attempted update and share existing transcript cache invalidation.
- 2026-12-13 — Choice: T3, enrolled receipt status: Keep a known live buffered draft eligible for Enter-only handling and mark a failed lookup on a reserved attempt uncertain.
- 2026-12-13 — Choice: T3, authority restoration: Restore ordinary actions at user or card admission, after checking the bound old turn.
- 2026-12-13 — Choice: T3, idle transition: Wake queued ordinary input when the matching private turn ends.

- 2026-12-13 — T5 accepted (band: self): the final worker reported 113 passing viewer tests at 1056943dc. The integrated recovery suite passed all eight checks after the machine and hub corrections, including C1, C3 and the admitted stop with a lost reply. The full build uses the dedicated stop route so an older machine cannot dispatch a generic stop. The machine supplies pending and stopped binding proofs, and the hub uses the ordinary launch quota guard while preserving exact lost-reply reconciliation.
- 2026-12-13 — Choice: T5, durable recovery: Store original binding, dispatch and admission state, stable replacement identity and launch body in the conversation's private recovery operation.
- 2026-12-13 — Choice: T5, stop ownership: Accept initial standalone receipt evidence before saving stop intent. Once saved, defer cancellation to the exact machine stop reply, which distinguishes prior admission from an unstarted request.
- 2026-12-13 — Choice: T5, public status: Use static retry and recovery text and expose only the delivery control fields. Keep stored machine errors, recovery tokens and card details private.
- 2026-12-13 — Choice: T5, runtime and test seams: Use shared follow delivery and list helpers, with narrow injectable seams for fault tests.
- 2026-12-13 — Choice: T5, user input: Hold chat and card notifications on their originating queues until handoff and reuse the card trailer to carry saved answers and the card text.
- 2026-12-13 — Choice: T5, slot waiting: Promote a waiting replacement through the normal waiting-start path and wake the ordinary queue on readiness.
- 2026-12-13 — Choice: T5, existing behavior: Reuse the shared placement and queue migration helpers for follow recovery. Direct user-message restarts retain the ordinary path.

- 2026-12-13 — The first standard Gemini remediation request created waiting session wc-20356466d8cb-worker-13 with no worktree and a quota reopening on December 17. Stopped the waiting request. The Gemini Neon retry also returned a December 17 quota hold as session wc-20356466d8cb-worker-14. Both waiting requests are stopped. Use the available GPT implementation family with the same focused briefs.

- 2026-12-13 — T6 accepted (band: self): Retested 94 passing storage and protocol checks at 8e317ec92. Both runtime holds preserve source decisions and generations, and true lifecycle changes still retire their follows.
- 2026-12-13 — Choice: T6, `project-follow.js`: use the existing project-lead eligibility error strings as the two runtime-hold reasons, preserving their established guard messages.
- 2026-12-13 — Choice: T6, `project-follow.js`: record facts during the runtime hold and schedule delivery on resume; retain existing handoff-in-flight intake behavior.
- 2026-12-13 — Choice: T6, `app-project-follow.test.js`: use a bounded wait for the real settings-write reconciliation callback and simulate a missing snapshot to exercise deletion.
- 2026-12-13 — Choice: T6, `project-lead.md`: document the stable reply fields and indicate additional list-summary fields without claiming a fixed full shape.

- 2026-12-13 — T7 accepted (band: self): Retested 15 delivery checks at 63dc8490f. Integrated tests also cover pausing buffered work on the same generation without finalizing it, and retaining confirmed-unsent items for delivery when that pause ends.
- 2026-12-13 — Choice: T7, implementation: Retained a matching buffered draft as an unresolved owned draft; finalization confirms cancellation only when the exact receipt reports unsent.
- 2026-12-13 — Choice: T7, implementation: Stubbed scheduled reconciliation in the new test to exercise each receipt outcome deterministically while calling the real unfollow operation.
- 2026-12-13 — Choice: T7, implementation: Used the existing live retry test for eligible buffered behavior and added a direct delivery gate assertion for retired typing refusals.

- 2026-12-13 — T8 accepted (band: self): Retested exact machine Spec at 40e6990ba with 90 passing and the reproduced baseline failure. The integrated exact stop route uses the same positive proof rule; the real HTTP fixture passed.
- 2026-12-13 — Choice: T8, `lead-input.js`: Use the existing connector transcript record offset as the proof of matching input; accept Claude's queue record only with its inline request offset. This avoids adding a connector contract or changing ordinary receipt semantics.
- 2026-12-13 — Choice: T8, `lead-input.test.js`: Extend the existing real HTTP Claude fixture and simulate an accepted-but-unproven receipt, then replay exact linked transcript input against that same receipt.

- 2026-12-13 — T9 accepted (band: self): Retested 12 recovery checks at e314560fd. The integrated retry also verifies the exact pane has stopped before preparing a fresh replacement; 42 combined follow and recovery checks passed.
- 2026-12-13 — Choice: T9, `project-follow-recovery.js`: retain retired replacement names in the operation so successive explicitly retried terminal attempts cannot reuse machine names; persist terminal attempt evidence before allowing a new identity.
- 2026-12-13 — Choice: T9, `app-project-follow-recovery.test.js`: model the production replay with a hidden listing and exact terminal POST response, covering all three terminal statuses in one fixture.

- 2026-12-13 — T10 accepted (band: self): Retested all 90 popup browser checks at e8e69ac20 in Chromium and Firefox. Compared the final 390 × 844 capture against the approved artifact, including the list border, header divider and empty text.
- 2026-12-13 — Choice: T10, `assistant-popup.css`: Scoped the 4 px top-margin and 8 px-per-side header-padding reductions to the mobile empty list using `:has`, preserving the full control sizes.

- 2026-12-14 — T11 accepted (band: self): Retested 45 delivery and durable-admission checks at 546a02e3e. Only an exact enrolled buffered head can complete the older reservation ahead of newly queued ordinary input.
- 2026-12-14 — Choice: T11, `viewer/test/app-project-follow-delivery.test.js`: use the active-turn receipt reconciliation path to settle the private turn in the race regression.

- 2026-12-14 — T13 accepted (band: self): Retested 95 storage and protocol checks at ce69271fb. Targeted and unfiltered history share source eligibility, including source mutations before the retirement write.
- 2026-12-14 — Choice: T13, `viewer/app/project-follow.js`: A targeted source with no follow now returns an empty list, matching the unfiltered eligibility filter instead of a synthetic `none` entry.
- 2026-12-14 — Choice: T13, `viewer/test/app-project-follow.test.js`: Used snapshot overrides to test source changes before reconciliation and compared both recap forms in one lifecycle regression test.

- 2026-12-14 — T12 accepted (band: self): Retested the machine Spec at e43419afb. The 91 passing checks include the exact matching discard and recovery stop. The only failure is the existing name guard, reproduced on the comparison commit.
- 2026-12-14 — Choice: T12, `machine/lib/lead-input.js`: require the bound queue record and connector result to match offset, end offset, and optional queue ID; this preserves the connector's existing identifier fallback while requiring a concrete prior admission.
- 2026-12-14 — Choice: T12, `machine/test/lead-input.test.js`: use the recovery route's unattended-typing guard as an observable sentinel for whether stop admission is reached, and inspect the persisted sessions file for settlement.
- 2026-12-14 — Choice: T12, `machine/test/lead-input.test.js`: inject connector evidence to cover missing, mismatched, unrelated-reason, ordinary-receipt, and previously consumed cases alongside real Claude transcript evidence.

- 2026-12-14 — T14 accepted (band: self): Retested all 22 full-conversation browser cases. The recovered 1280 × 800 screenshot includes the transcript and matches the approved overlay bounds, header and first row. The evidence checkpoint includes the approved desktop member.

- 2026-12-14 — T15 accepted (band: self): Retested the exact machine Spec at 275e8adbb with 92 passing and only the reproduced baseline failure. Both independent first-scan probes passed after the integrated transcript-discovery check, including guarded stop cancellation.
- 2026-12-14 — Choice: T15, `machine/lib/lead-input.js`: apply the same narrowly scoped discard settlement during immediate submit verification, so a first scan there also retains the proof.
- 2026-12-14 — Choice: T15, `machine/test/lead-input.test.js`: use injected malformed offsets and missing records alongside real Claude transcript records to verify the first-scan boundary; check accepted-unproven before restoring pending for the real recovery.

- 2026-12-14 — T17 accepted (band: self): The authenticated initial POST and its exact counterpart passed independently. The malformed proof stayed uncertain and the ordinary receipt path was preserved.
- 2026-12-14 — Choice: T17, `machine/test/lead-input.test.js`: wrap the real Claude evidence reader to corrupt the queue offset, then restore exact evidence on lookup; use a second initial submission as the valid counterpart.

- 2026-12-14 — T18 accepted (band: self): The authenticated probe rejected another session and preserved exact and ordinary replies. The connector suite passed all 15 cases, including first-scan and saved-queue paths.
- 2026-12-14 — Choice: T18, `machine/test/lead-send-now-evidence.test.js`: use a table of discard row variants in a connector-level regression test; verify both scan paths and ordinary receipt compatibility in the same fixture.

- 2026-12-14 — T16 accepted (band: self): The authenticated restarted-hub probe delivered ordinary chat and emptied the queue. The focused viewer rerun passed all 47 checks, including exact and mismatched receipt cases. In the first run a background reconciliation won the fixture race before its explicit lookup.

- 2026-12-14 — T19 accepted (band: self): Verified the resolved recovery citation and original source contents. The integrated guide audit also corrected the remaining line shifts and checked all 1298 source citations and 209 local links.
- 2026-12-14 — Choice: T19, `assistant-and-project-lead.md` and `threads.md`: cite the actual take-back guard range instead of the previously cited adjacent closing brace or unrelated retry state.
- 2026-12-14 — Choice: T19, `projects-and-tools.md`: cite the session-list problems construction instead of the previously cited adjacent closing brace.

- 2026-12-14 — T20 accepted (band: self): Verified the literal guide ranges contain the project folder scan and Git check, and the claim commit and push. The integrated edit removes the stale writer-admission citation.

- 2026-12-14 — T21 accepted (band: self): Independently reran all 52 polling and hot-path checks, both isolated hub failures, and all 46 follow checks. Startup, source, settings and compaction work stay within the initialized index and exact followed sources.
- 2026-12-14 — Choice: T21, `viewer/test/app-scan-hot-paths.test.js`: added two focused regression cases covering index reads and pre-init scheduling.
- 2026-12-14 — Choice: T21, `viewer/app/project-follow.js`: filter retired memberships before fetching the exact source, including when a destination remains indexed for other work.

- 2026-12-14 — T22 accepted (band: self): Independently reran all 48 follow and recovery checks. Both pre-sweep races and exact replays preserved the same membership, made its saved fact deliverable, and left old generations fenced.
- 2026-12-14 — Choice: T22, `viewer/test/app-project-follow.test.js`: used one parameterized action-path test for the two race scenarios, gating the source snapshot and disabling delivery scheduling to inspect pending facts before and after the sweep.
- 2026-12-14 — Choice: T22, `viewer/test/app-project-follow.test.js`: compared the entire saved membership and pending map to verify cursor, provenance and facts remain unchanged, then checked delivery eligibility after resumption.
