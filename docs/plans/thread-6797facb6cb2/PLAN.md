---
slug: thread-6797facb6cb2
status: verifying
created: 2026-12-18
---

# Recover messages when a helper stops

Read IDEA.md for the narrowed goal. MAP.md and earlier decisions record the investigation and original scope.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning | The lead must be reachable in the normal wait case and recoverable when it cannot respond | user |
| D2 | A prompt lead reply is the primary requirement | A worker can fail and the lead can handle it as long as the person can reach the lead | user |
| D3 | Use the native full-suite wait as the acceptance fixture | Both status messages reached the same lead turn. Repeated waits delayed the reply | defaulted |
| D4 | Run the two managed commands under the current lead launch and yield the lead turn | Shorter waits still depend on busy steering. Carrying jobs across replacement needs independent checkout custody. Launch scope keeps the same process alive while the lead takes ordinary turns | adopted |
| D5 | Show delivery, public reply, and activity using their own evidence | A receipt cannot establish what the model read or answered. A healthy silent job does not establish a failed lead | adopted |
| D6 | Reuse keyed delivery and restart controls | Existing control fences preserve inputs and distinguish pending effects from confirmed outcomes | adopted |
| D7 | Use existing command authorization and provider capabilities | Sandboxed Codex and multi-repo leads without command authority get helper yielding, status, and recovery. No new shell authority is needed for the observed failure | defaulted |

| D8 | Approve the six revised chat mockups in version `gv-48bfaaf9-7863-481f-8203-3c0ebb9a11f3` | The screens show when a reply is pending or visible, when tests can be cancelled, and when the lead can be restarted | user |

| D9 | Run managed full tests in a machine-owned checkout of the reserved commit | Replies and later edits can proceed without changing which files are tested | review-round-1 |
| D10 | Give interrupted completion one bounded retry and hold uncertain effects for recovery | An accepted notice can be lost when its turn fails, while repeating a push or publication could duplicate an effect | review-round-1 |
| D11 | Keep terminal takeover available after the managed job and its pending completion settle | Manual control and automated continuation need an unambiguous owner | review-round-1 |

| D12 | Reject new sends to workers confirmed stopped | The observed reply arrived after the worker stopped and could never leave its queue | user, card `6e9b4f43-a00a-ff39-c20c-81132a7bc8d2` |

| D13 | Preserve messages left when a helper ends and hand them to the agent managing its work | The stopped-worker send guard fixes late sends, and the task owner can also resolve work that was already queued | user, card `02c03815-0977-d3a6-2eba-ecf946fd3bdf` |
| D14 | Stop automatic completion after its notice is interrupted and keep the result available for recovery | A durable attention state avoids a silent stall and lets terminal takeover resume after settlement | review-round-2 |

| D15 | Run managed full suites without the existing shared test-result cache | Existing result keys do not establish the dependency contents that produced a pass | review-round-3 |
| D16 | Use the same confirmed-stop rule for all non-lead helpers in recovery | Late messages to an ended sub-lead or verifier can strand in the same way as messages to a worker | review-round-3 |

| D17 | Continue reviewing the saved delivery and recovery fixes | Collin chose Keep going at the review check-in after Round 5 | user, card `92b78c82-c629-af9f-46cb-0cfbe3b1b948` |

| D18 | Move the capped candidate toward build | Collin accepted candidate `e6d3747fdf49aa5081ff4dafcdc3522dc8f08fed` with Check Once Built items 1–4 | user, card `869940bf-8804-4294-4bc1-975fdf4c191d` |

| D19 | Narrow the approved scope to helper queues | Collin confirmed leads are already responsive in day-to-day use. Carry forward the stopped-helper refusal and queue recovery from D12, D13 and D16 | idea-change, card `ed533893-6666-ca2d-b65a-5c95f4d59b3a` |

| D20 | Move the narrowed helper queue candidate toward build | Collin accepted `429eb3ae8a530a268a272c0879c8e830c45cafa5` with Check Once Built item 4 | user, card `78749150-3626-d99e-1759-a4624ce95a94` |

D8 was approved for the earlier scope. Those chat mockups and its managed-wait checks are historical. The narrowed scope uses the existing agent detail and notice treatments, so it needs no separate chat mockup approval.

D8 was approved on question `822401a2-b7c0-bca0-fbe9-57fa507a5b97` in group `ga-a8f632b5-700c-4d96-be99-dfda699811fd`. The approved files are listed in display order.

| Card | Path | Screen | Size |
|---|---|---|---|
| `94e43960-383a-4a6d-92da-b77126d45e03` | `docs/plans/thread-6797facb6cb2/artifacts/mockup-running-mobile-v2.html` | Replied · test run active · mobile | 390 × 844 |
| `a685970b-eb0a-47dc-bad2-8b6c895ccefb` | `docs/plans/thread-6797facb6cb2/artifacts/mockup-running-desktop-v2.html` | Replied · test run active · desktop | 1280 × 800 |
| `1137af7f-0ffc-417f-abd6-165b3ed1271c` | `docs/plans/thread-6797facb6cb2/artifacts/mockup-accepted-mobile-v2.html` | Accepted · lead responding · mobile | 390 × 844 |
| `20484a6e-66e9-4373-93ea-c3a2e1628949` | `docs/plans/thread-6797facb6cb2/artifacts/mockup-accepted-desktop-v2.html` | Accepted · lead responding · desktop | 1280 × 800 |
| `a9eb9d3f-b5ac-40a3-9d07-68094860313d` | `docs/plans/thread-6797facb6cb2/artifacts/mockup-unavailable-mobile-v2.html` | Lead unavailable · mobile | 390 × 844 |
| `4cd139cc-95f7-4cda-b516-4f41e9724f90` | `docs/plans/thread-6797facb6cb2/artifacts/mockup-unavailable-desktop-v2.html` | Lead unavailable · desktop | 1280 × 800 |

## Spec

### Flow

```mermaid
flowchart TD
  Send["Agent sends a message to a helper"] --> Check{"Helper exit confirmed?"}
  Check -- Yes --> Refuse["Tell the sender the helper has ended"]
  Check -- No --> Queue["Queue the message for ordinary delivery"]
  Queue --> End["If the helper ends, save pending messages"]
  End --> Owner["Notify the agent managing the work"]
  Owner --> Resolve["Account for each message"]
  Resolve --> Ask["Ask the user when they can take action"]
```

### S4. Prevent and recover undeliverable helper messages

- For an ordinary same-thread agent message, resolve the exact destination at admission. Before storing a new card or queue entry, refuse a send to a non-lead helper with proven terminal state and return a clear failure naming the recipient. Use the native terminal receipt or confirmed runner exit for the exact launch. For a legacy helper, use the existing exact-session machine check showing it is no longer running. For these helper stops, the machine must obtain exit proof before stopping an active message-start chain, clearing submit or tool state, finalizing message delivery, retiring the checkout or committing stopped status. Lead Restart and Archive retain their existing admission and pending-stop contracts. Until then return the pending outcome with the original launch identity. The hub must preserve live, turn and queue state until that proof or a confirmed cancellation before launch. A local stopped flag, a pending stop or missing machine contact alone does not prove exit. A helper that was explicitly cancelled before launch can use its confirmed cancellation. Include locally stopped helpers with unresolved queues in the existing roster reconciliation until exact stop evidence is saved or an exact positive machine observation confirms the same launch is still running. On that observation reconcile the failed stop, restore its live eligibility, and resume delivery when ordinary gates permit. While confirmation is pending, keep the entries under their original session and do not infer a lost delivery. Preserve queueing for live busy helpers and replay receipts for already admitted sends. Serialize admission with the proven stop or exit transition.
- On proven terminal state, durably capture the remaining queue in order before retiring entries from delivery. Reuse an existing entry ID or assign and persist a distinct recovery ID on first capture for entries without one. Keep duplicate text as distinct items. Classify known undelivered and uncertain attempted delivery using available receipts. Keep provenance and proven card links, and show unavailable links as unknown. A saved result stays durable even if its notice was undelivered. Apply the same capture rule to late internal events or result notices for the retired helper.
- Have one private recovery record per ended helper with item-level outcomes and an outstanding notice for the current owner. Choose the live starter first, then the nearest live supervising agent in the recorded starter chain, then the active thread lead. With no live owner, preserve unresolved items for the lead’s restart context. A delivered notice is not a settlement. Add authenticated `wc.js session recovery read` and `wc.js session recovery settle` operations scoped to this record and its current owner. The latter binds each item's disposition and owner revision. Accept stale or handled with a reason, escalation linked to the existing decision card, or handoff to a live replacement verified against the thread's saved task and replacement attempt. Admit a handoff through the settle operation so the hub records the handoff receipt and queues the replacement context together. Bind both to the recovery item and destination, return the same receipt on an exact retry, and require a successor to reconcile an existing receipt before acting on that item. If ownership changes before settlement, send the new owner the unresolved items. If new items arrive after a notice, make those items available through one coalesced update. Persist the owner and coverage of each notice so retries, late data and repeated exits do not duplicate work. Never deliver recovered instructions as new commands. Define the recovery command syntax and receipt semantics once in `protocol/app/cards.md`. Have `protocol/app/lead.md` and `protocol/app/sub-lead.md` reference that contract, and give other eligible owners the same read-and-settle instructions through the private notice. If an owner settles the notice turn without handling its items, send one reminder through existing quiet-turn handling. If the reminder turn also settles without an outcome, or a notice or reminder is definitively refused before a turn starts, preserve the unresolved items, settle the unusable notice outside the delivery queue, and advance custody to the next live supervisor once. If no higher owner is reachable, keep the work available in the lead’s recovery state and restart context. An uncertain notice is reconciled before sending it to another owner. When the lead owns unresolved recovery, keep the pending work visible in agent details and use existing lead controls if the lead becomes unavailable. Ask the user only for a concrete decision or available recovery action.
- In agent details show recovery status while a helper’s stopped queue is privately owned. Route ended-queue and reasoned helper-exit notices through the existing private owner route, with any actionable escalation kept available. Show a user prompt when the owning agent needs a concrete decision or the lead itself needs an available recovery action. Keep existing live-stall and lead recovery behavior.
- Update the existing agent details and thread guide for the send refusal and the private recovery status. Use existing status and notice components.
- Extend `viewer/test/app-hub-delivery.test.js` and `viewer/test/app-queue-watchdog.test.js` for sends before and after confirmed stop, a failed legacy kill through the machine stop handler with submit and tool state intact, then an exact `running:false` reconciliation or an exact still-running observation that restores delivery, late sends to a sub-lead, replay across stop, separate equal-text entries with no IDs, preserved results, uncertain delivery, owner exit after acceptance or after a committed handoff, reminder, terminal notice refusal and escalation, a late item after settlement, restart and duplicate stop events, and both ended-helper warnings yielding to private ownership.

### Validation

- `node --test machine/test/service.test.js`
- `npm --prefix viewer test -- test/app-queue-watchdog.test.js test/app-hub-delivery.test.js test/app-quiet.test.js test/app-archive-confirmed.test.js test/protocol-rules.test.js`
- Reproduce the observed sequence with a confirmed helper stop followed by a new message. Verify that the sender receives a refusal and no queue entry or dismiss-only warning is created.
- Queue a message while a helper is busy, then confirm its exit. Verify that the owning agent can inspect and settle it, including through owner replacement. Preserve result evidence and avoid repeating a committed handoff. Keep the user out of the recovery flow unless there is a specific action or decision.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 4 | Fail a legacy helper kill with an active message-start chain. Confirm the original chain resumes after an exact still-running observation and no stopped receipt was emitted. | 7 |

## Review Rounds

### Round 1 — 2026-12-22

**Input:** f446bfc2a65df68e66693f2a9af94dc876b6f16f

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Mutable full-run checkout | blocking | upheld | S1 pins execution to a dedicated checkout for the full run. |
| Lead protocol still directs waiting in place | blocking | upheld | Both lenses reported this. S1 specifies production instructions and validation. |
| Consumed wake can leave an unfinished workflow idle | major | upheld | S1 defines a bounded recovery notice and prior-effect checks. |
| Unkeyed context hold has no applicable recovery control | major | upheld | S3 enables confirmed Restart for the exact stuck launch and hold. |
| Terminal takeover can race managed continuation | major | upheld | S1 fences takeover while the managed workflow is pending. |
| Ended-lead composer behavior was implicit | minor | upheld | S3 matches the approved composer and preserves admitted restart input. |
| Missing focused regression commands | minor | upheld | Validation includes the succession and runtime-stability fixtures. |
| Missing user guide updates | minor | upheld | S3 names the guide and index updates. |
| Live provider validation needs an observable check | minor | check-once-built | Check 1 covers actual provider behavior. Scripted validation covers deterministic logic. |
| Claude transcript attribution after refresh | minor | check-once-built | Check 2 covers the provider-specific mapping and visibility. |

**Changed since planning:** Initial review of the complete Spec and six approved chat screens.

### Round 2 — 2026-12-22

**Input:** 4990825e38f08cf185235393f146982868f5bd62 (with the runtime-stability command path corrected in this reservation)

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Shared dependencies can mismatch the reserved checkout | blocking | upheld | Both lenses identified setup ambiguity. Match the committed lockfile and keep the dependency set stable through execution. |
| Nonzero run may have verified baseline failures | major | upheld | Preserve the existing baseline comparison and evidence gate. |
| Takeover can stay blocked after completion is abandoned | major | upheld | Both lenses identified this. Durably retire the automatic continuation and release the fence after delivery settles, keeping effect uncertainty intact. |
| Automatic recovery notice adds delivery complexity | minor | upheld | Use a durable attention state and a user-directed request to review the result. |
| Missing protocol regression check | minor | upheld | Add `viewer/test/protocol-rules.test.js` to Validation. |

**Changed since Round 1:** Production lead instructions, isolated full runs, interrupted completion recovery, takeover admission, unkeyed-hold Restart, ended-lead composer, user guides and focused validation. The approved screens remain the design reference.

### Round 3 — 2026-12-22

**Input:** 61fa75416446d58fbb413b0894ae38951844f2aa

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Shared cached pass lacks dependency provenance | blocking | upheld | Disable existing shared test-result cache for managed full suites. |
| Send gate and recovery cover different helper roles | major | upheld | Apply the same terminal rule to non-lead helpers. |
| Legacy stopped flag does not confirm exit | major | upheld | Require exact machine evidence. |
| Older queue entries lack identity and card links | major | upheld | Assign stable IDs and preserve unknown links. |
| Notice acceptance does not settle ownership | major | upheld | Track item outcomes and notify the current owner of unresolved or late items. |
| Terminal failure before completion-notice acceptance can strand the workflow | major | upheld | Use bounded ordinary retries and retire to attention after terminal failure. |
| Completion acknowledgment was undefined | minor | upheld | Define the durable completion-ID acknowledgment and permit remediation as the next step. |
| Guide omitted review-result action and helper recovery status | minor | upheld | Document both using existing UI treatments. |
| Separate helper-exit card remains dismiss-only | minor | upheld | Use the private recovery path for both cards. |

**Changed since Round 2:** Dependency identity, baseline failures, interrupted completion and takeover, protocol validation, and approved stopped-helper send refusal and queue recovery (S4).

### Round 4 — 2026-12-22

**Input:** 2e3c602db94cd809fd567f36331696b24832270c

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| A completed workflow cannot record its checkpoint | major | upheld | Add the acknowledge operation and instruction for the lead. |
| Owners have no way to settle recovered items | major | upheld | Name read and settle operations and update the role rules and private notice. |
| Definitive refusal can retry forever | major | upheld | Permit one additional completion-notice delivery attempt and persist the bound. |
| Existing locally stopped helpers are skipped by roster reconciliation | major | upheld | Include unresolved helper queues until terminal evidence is saved. |
| A handoff can succeed before its item is settled | major | upheld | Commit the queue handoff and its receipt together under item identity. |
| Supervisor order and replacement proof were implicit | minor | upheld | Rank owners and require a bound live replacement. |
| A silent but live owner can leave the record unresolved | minor | upheld | Use one reminder and transfer to a live supervisor if handling still does not occur. |
| Validation omitted terminal delivery failure and positive legacy proof | minor | upheld | Extend the existing focused fixtures. |
| Prove a managed run sets cache bypass | minor | check-once-built | Check 3 proves actual execution despite seeded shared results. |

**Changed since Round 3:** Managed run cache bypass, completion acknowledgment and failed notice delivery, confirmed terminal evidence for every helper, recovery item identity and owner settlement, and guide and exit-notice behavior.

### Round 5 — 2026-12-22

**Input:** 0245e4719f72320ed005dfbe59ea1373cef34417

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Acknowledgment may precede durable admission of the next step | major | upheld | Require durable evidence of completion, admission or a saved continuation. |
| Failed completion notice can stay at the queue head | major | upheld | Retire the notice from delivery while preserving its evidence. |
| Permanent recovery-notice refusal can strand custody | major | upheld | Settle the failed notice and advance custody or expose lead recovery. |
| An exact still-running observation may leave a helper marked stopped | major | upheld | Restore eligibility through ordinary delivery gates. |
| Transport retry needs a fresh submit identity | minor | upheld | Keep the logical completion ID and retry a definitive refusal with a fresh submit ID. |
| Recovery reminder and one supervisor transfer are unnecessary | minor | declined | Visibility alone leaves a live owner’s unresolved items unhandled, the failure found in Round 4. Reuse the existing reminder and bound the transfer. |
| Recovery commands lack a single canonical reference | minor | upheld | Document the contract in `cards.md` and reference it in the role rules. |

**Review check-in settled:** See D17.

**Changed since Round 4:** Completion acknowledgment and bounded notice delivery, stop-evidence rechecks, authenticated recovery settlement and atomic replacement handoffs, owner reminder and escalation, and their validation.

### Round 6 — 2026-12-22

**Input:** 9fb724a397e2ea132a6addb867cfb46488bd22c0

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Acknowledgment can cite a note whose continuation will never run | major | upheld | Specify verified workflow receipts bound to completion. Unmatched cases stay in the attention path. Both lenses identified reference ambiguity. |
| Failed legacy stop destructively clears live helper state before proof | major | upheld | Require machine and hub exit proof before terminal side effects and test the real stop handler. |
| Acknowledge argument terminology differs | minor | upheld | Use durable workflow reference in both instructions and tool contract. |

**Changed since Round 5:** Require durable next-step evidence before acknowledgment, retire failed notices out of the delivery queue, bound recovery custody on notice refusal, restore a helper confirmed still running and distinguish a retry from a replay.

### Round 7 — 2026-12-22

**Input:** acc61e1c929e3651ca05afe8c410c33e39659727

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Normal readiness finishes cannot acknowledge | blocking | upheld | Use Done, steps-only verifier and exact closed-PR reply evidence as appropriate. Both lenses reported the omission. |
| Local remediation cannot acknowledge | major | upheld | Use the verifier receipt for the repaired candidate bound to the failed revision. |
| Remote write can succeed without a durable return receipt | major | upheld | Prepare the exact effect before the existing operation and reconcile from remote evidence. |
| Broad signature changes are unnecessary | minor | upheld | Reuse existing card and helper receipts and scope the pre-effect record to Git/PR writes. |
| Legacy stop change boundary is unclear | minor | upheld | Apply the new stop requirements to helper stops and preserve the lead stop contracts. |
| Active message-start chain survives a failed kill | minor | check-once-built | Check 4 covers exact chain usability and absence of a stopped receipt. |

**Changed since Round 6:** Bind the managed completion acknowledgment to a recorded next-step action and require legacy helper exit proof before clearing machine or hub state. Added the relevant machine fixture.

### Round 8 — 2026-12-22

**Input:** 928f7d05aafd3dcc3725362681bd0997e3365af0

**Outcome:** unclean

**Lanes:** Claude intent and GPT mechanics

| Finding | Severity | Verdict | Resolution |
|---|---|---|---|
| Closed PR cannot produce a normal public reply from a private wake | blocking | upheld | Publish a bounded hub-generated status from the exact result and settle it atomically. |
| Failed revision was confused with baseline comparison commit | major | upheld | Use the failed revision as the picker base and preserve the independent baseline comparison. Both lenses reported this. |
| Prepared Git intent does not enforce the covered SHA on push | major | upheld | Remove the intent path and use the exact covered SHA with the existing authorized push operation. |
| A push receipt can close a still-unfinished publication | major | upheld | Close on the next wait or matching workflow receipt, never on the intermediate write. |
| Git prepare and reconciliation receipts add scope without removing a dependency | minor | upheld | Remove the separate write receipt path. Keep existing Git/PR verification and resume from observed remote state. |

**Changed since Round 7:** Normal readiness and remediation acknowledgment, pre-write intent and remote effect reconciliation, and helper stop handling for active message-start chains.

**Previous capped candidate retired:** D19 supersedes the earlier Move to build choice. No build started under that choice.

**Current capped candidate:** `429eb3ae8a530a268a272c0879c8e830c45cafa5`. The narrower Spec retains the reviewed helper queue behavior only. Carry Check Once Built item 4 into verification. Move to build accepted in D20. The approved Spec with its flow diagram and carried check is the approval candidate. Capped choice card `78749150-3626-d99e-1759-a4624ce95a94`.

## Prior Work

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Confirm helper exit before machine stop side effects (tricky) | machine/service.js, relevant machine/lib, machine/test/service.test.js | gpt-6.2-sol | wc-6797facb6cb2-worker | Machine service suite, Check Once Built 4 | done |
| T2 | Refuse post-exit sends and recover existing helper queues privately (tricky) | viewer/app backend except agents.js, existing focused viewer Node fixtures, protocol/app contract and roles, native machine recovery tools and their existing fixtures | gpt-6.2-sol | wc-6797facb6cb2-worker-8 | Five approved viewer Node fixtures and incident and recovery scenarios | done |
| T3 | Show private recovery status in agent details and update the thread guide (tricky) | viewer/app/agents.js, viewer/pages/agents.js, relevant existing viewer agents fixtures, docs/guide | gpt-6.2-sol | wc-6797facb6cb2-worker-3 | Existing agent detail checks and guide citations | done |
| T4 | Refresh guide source references for changed code (tricky) | docs/guide existing answers only | gpt-6.2-sol | wc-6797facb6cb2-worker-4 | Script-driven line mapping and citation audit | done |
| T5 | Validate established helper lifecycle fixtures with exact exit evidence (tricky) | Adjacent existing viewer lifecycle fixtures and their test helpers, no production code | gpt-6.2-sol | wc-6797facb6cb2-worker-7 | Adjacent helper stop and restart Node checks | done |
| T6 | Preserve hub lifecycle behavior and bring old stop fixtures up to the exact proof contract (tricky) | viewer/app/sessions.js and existing six failing lifecycle tests and test helpers when required | gpt-6.2-sol | wc-6797facb6cb2-worker-11 | Ended, Kimi hub, post-verify, runtime, message-start and restart-routing focused tests | done |
| T7 | Make machine stop fixtures observe confirmed exit under load (tricky) | Existing machine service, screen, Win, Kimi and session compaction fixtures | gpt-6.2-sol | wc-6797facb6cb2-worker-9 | Five failed machine test files and Check Once Built 4 | done |
| T8 | Scope native recovery tools to roles that can own recovery (tricky) | machine/lib/native/tools.js and existing native runner and remote planning test fixtures only | gpt-6.2-sol | wc-6797facb6cb2-worker-10 | Native runner and four remote stream mapper/designer launch checks | done |

## Log

Investigated 23 saved ended-agent warnings across four threads. Five had direct messages sent after recorded shutdown, and 22 were dismissed. Historical queue compaction limits attribution of individual messages. D12 and D13 are incorporated in S4. The narrowed Plan carries only the failed-stop Check Once Built item. Earlier checks remain recorded with the retired candidate in Git history.

The map was checked against pinned local code. Its remote freshness check could not run because DNS resolution failed. The design comparison checked the outstanding reply, wait and recovery paths against current source. Test and provider validation remain for the build.

- 2026-12-22 — T1 accepted (band: self) at e45483e897e6acc0e1d05ff9f00d9469ef6fe2c4. Independently ran the machine service file in that checkout, with 165 passes and zero failures. Check Once Built 4 passed through the authenticated machine Stop, roster and message-start routes.
- 2026-12-22 — Choice: T1, machine Stop: Use the existing tri-state tmux roster and include flat launch identity in the pending HTTP 202 response.
- 2026-12-22 — Choice: T1, fatal and verifier cleanup: Share the helper proof with fatal cleanup and move the verifier's chain stop after its existing proof.
- 2026-12-22 — Choice: T1, Archive: Carry a pending legacy helper through the existing archive pending response and keep checkout cleanup deferred.
- 2026-12-22 — Choice: T1, test fixtures: Exercise explicit kill failure and unknown liveness with the tmux shim, then resume via Claude transcript evidence and confirm stop while a longer tmux name remains. Update the recovered-pane fake to show absence after successful Stop.

- 2026-12-22 — T3 accepted (band: self) at 9820a3745b5f9ffa0077b7a087120b022d4d0d2e. Independently reran 32 Node fixtures and 57 Chromium cases (3 existing skips) with a temporary no-record recovery boundary stub. The integrated run will use the real T2 projection and exercise the complete seam.
- 2026-12-22 — Choice: T3, Agents projection and Details: Use an optional `helper_recovery` field, append the pending count to the existing details status line, and say when recovery is waiting for a lead.
- 2026-12-22 — Choice: T3, agent fixture: Use one desktop fixture for owned, waiting and cleared states, and isolated Node fixtures for the service boundary.
- 2026-12-22 — Choice: T3, guide: Put stopped-helper recovery beside the live queue guidance and index the new answer.

- 2026-12-22 — T2 first attempt reached its two-run guardrail with 232 of 233 focused viewer checks passing. The remaining fixture changes the starter identity between a launch and its exact retry. The reported checkpoint 107d155ff is unaccepted and remains outside the build tip. The replacement brief keeps the same task, corrects setup identity ordering, covers uncertain notice transfer and decisions linked by non-lead owners, and checks the existing CLI's native-agent availability.

- 2026-12-22 — T2 replacement: the machine refused the in-place native relaunch with the escalated effort, so started a fresh native worker in a new checkout using the dedicated launch tool. The brief identifies the exact partial commits to import and the focused acceptance gates.

- 2026-12-22 — Preflight on the unaccepted T2 checkpoint c6cb9f3bfaeae1c8eff8bd8e1966160c2141ac21 found 11 failures in adjacent lifecycle fixtures. T5 owns production-faithful fixture updates, while T2 keeps ownership of the existing planning and generic helper notification paths.

- 2026-12-22 — T2 second attempt blocked at 237 of 238 approved viewer checks. Its test expected 200 from a real question-card press that returns 202. Native runner passed 87 of 87. A machine service rerun reported a pre-stop paste fixture failure, to be checked on the final candidate. The checkpoint bb1649c5e3882ef07b017eda43b6e2e9cc0a109d remains unaccepted. The baseline passed all 11 failing adjacent lifecycle cases selected from the earlier checkpoint.

- 2026-12-22 — T2 repair worker uses the second checkpoint as its input. Its brief names the exact response-code repair, the existing private planning and generic worker exit notices, and the isolated Check 4 command before the larger gates.

- 2026-12-22 — T4 accepted (band: self) at 92b1c6682ef31bbc5de7a318f676572b559af9fb. Independently reran the report's Python audit against bb1649c5e3882ef07b017eda43b6e2e9cc0a109d. It resolved the index link, moved 63 citations and checked 41 source anchors. Recheck against the final hub revision before verification.
- 2026-12-22 — Choice: T4, guide scope: Wording names same-thread agent sends and distinguishes lead exit prompts. The moved guide citations map from the comparison commit in one pass and use exact code anchors where a cited range moved or was already stale. The committed T4 report lists each affected guide topic and its selected evidence.

- 2026-12-22 — T2 accepted (band: self) at 0f6e2dff4e0f0007487b2d4be033ce90b42a9517. Independently reran the approved viewer command (238 passes) and the native runner command (87 passes). The report checks the actual lead's post-stop refusal, private custody, exact reconciliation, and the two existing private exit notices with the T5 fixture overlay.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` stores private custody on the ended helper and uses an opaque revision per owner transition.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` accepts a historical legacy roster match by its saved token and attempt when the original hub record lacks an instance.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` captures a reasoned exit as an inspectable entry and keeps uncertain delivery separate from known undelivered work.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` keeps the active notice queued in the private record while detaching its original submit coordinates from the delivery queue.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` checks legacy status against exact stopped roster observations and retains uncertainty when the final legacy status lacks acceptance evidence.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` uses the existing asking message and `passes_on` relationship for non-lead escalation, requiring the referral to name the ended helper.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` tracks one reminder per owner revision across coalesced updates.
- 2026-12-22 — Choice: T2, `viewer/app/sessions.js` saves replacement ancestry at launch and binds a handoff to the original worker, task, local run and replacement attempt.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` returns the original receipt to the same live caller on exact replay after custody moves.
- 2026-12-22 — Choice: T2, `viewer/app/follow-through-publication.js` reuses the private transcript trailer for notices and handoff context.
- 2026-12-22 — Choice: T2, `viewer/app/threads.js` carries helper names and pending counts in restart context and reads the live private record separately.
- 2026-12-22 — Choice: T2, `machine/lib/native/tools.js` uses the existing session endpoint and returns structured terminal refusals, with no changes to the shell or lead-control operations.
- 2026-12-22 — Choice: T2, `viewer/test/app-quiet.test.js` limits synthetic launch identities to the Stop fixture helper.
- 2026-12-22 — Choice: T2, `viewer/test/app-queue-watchdog.test.js` reopens the same hub state directory to verify detached receipt custody across restart.
- 2026-12-22 — Choice: T2, `viewer/test/app-hub-delivery.test.js` uses an actual user press to close the negative escalation fixture’s card.
- 2026-12-22 — Choice: T2, `viewer/app/helper-recovery.js` gives the ordinary exit notice a private source so it stays out of public queue and transcript projections while preserving the existing message text.
- 2026-12-22 — Choice: T2, `viewer/app/sessions.js` uses the pending Stop flag to distinguish a requested stop from a spontaneous exit during roster reconciliation.
- 2026-12-22 — Choice: T2, `viewer/app/sessions.js` records a distinct proof kind for the accepted comparison recovery receipt, with the matched session identity and pane generation.
- 2026-12-22 — Choice: T2, Validation used a scratch Git clone of the assigned base with T2 working changes and T5's fixture-only patch from `6e4e141b8` to prove the private notices without editing T5's files in the assigned worktree.

- 2026-12-22 — T5 accepted (band: self) at 3f7cc74557661736bece0f312691ba603691e5fe. Independently reran all 154 adjacent lifecycle checks using the exact integrated T2 revision and T5's immutable fixture diff. Planning and spontaneous sub-lead confirmations delivered the established private notices without exposing their text to chat.
- 2026-12-22 — Choice: T5, `viewer/test/helpers/app-machine.js`: Use an opt-in list of helper roles and one UUID per launch so fixtures that seed unrelated identities retain their existing defaults.
- 2026-12-22 — Choice: T5, `viewer/test/helpers/app-planning.js`: Enable the opt-in for sub-leads across the planning harness, which is consumed only by the owned planning file, and preserve its authenticated remote alias.
- 2026-12-22 — Choice: T5, `viewer/test/app-comparison-fallback.test.js`: Scope generated identities to verifiers, authenticate the comparison proxy, and keep its existing running override.
- 2026-12-22 — Choice: T5, `viewer/test/app-hub.test.js`: Scope the machine option to the stop and spontaneous exit tests. Name the tested helper role in the test and check private delivery of the named sub-lead's notice.
- 2026-12-22 — Choice: T5, `viewer/test/app-hub-planning-typing.test.js`: Check the exact retirement request, keep the lead notice pending until retirement, and check that the delivered notice stays out of chat.
- 2026-12-22 — Choice: T5, `viewer/test/app-project-lead-helpers.test.js`: Use isolated setups for the two researcher stop fixtures so the shared project lead setup keeps its existing identity defaults.
- 2026-12-22 — Choice: T5, `viewer/test/app-session-meta.test.js`: Keep the terminated reviewer in the roster and assert the confirmed-stop response before inspecting metadata.
- 2026-12-22 — Choice: T5, Validation: Use a scratch clone of T5's assigned base with accepted T1/T3 and apply only the T2 production delta for the first run.
- 2026-12-22 — Integrated check 4 and the entire service file passed on cd41e47cb59e08c9d8f67408b65d49b7d90399fa. The Agents Node fixtures and the Chromium recovery Details fixture passed against the real recovered-status module. Final reanchors after T2 changed only two guide citation lines.

- 2026-12-22 — Independent verification round 2 passed on d4904a3a6d8784a34cb84286730ab5c0132f6657. Full-run coverage on that commit failed in viewer-node, machine, and one Chromium case. The comparison commit passed the reproduced viewer and machine fixtures. Recheck all previously failing files on the replacement candidate. The old chat stability browser case passed in isolated Chromium on both revisions. Remediation round 2 and the failed summary are recorded in COMPLETION.md, because the assigned document tool supports only PLAN.md and COMPLETION.md.

- 2026-12-22 — T6 accepted (band: self) at 182289d06d8667b97e1b0f81aeac77dcd7cae883. Independently reran 80 lifecycle cases and 238 approved viewer checks, all passed. Confirmed unexpected exits retain the ended status and exact requested stops retain stopped.
- 2026-12-22 — Choice: T6, `viewer/test/app-ended.test.js` enables generated identities for workers in the two failing fixtures only.
- 2026-12-22 — Choice: T6, `viewer/test/app-hub-runtime.test.js` derives the stopped verifier roster state from whether the cancellation DELETE ran.
- 2026-12-22 — Choice: T6, `viewer/test/app-kimi-hub.test.js` shares local worker identity and private-notice assertions and marks the starter as the active lead in the two-lead fixture.
- 2026-12-22 — Choice: T6, `viewer/test/app-message-start.test.js` uses a wrong pane generation before the matching roster record and asserts uncertain custody for the already dispatched chain entry.
- 2026-12-22 — Choice: T6, `viewer/test/app-post-verify.test.js` shares verifier identity and stopped roster builders across the three cancellation fixtures and models the thrown DELETE with an exact still-running record.
- 2026-12-22 — Choice: T6, `viewer/test/app-restart-routing.test.js` checks private ownership, reason and notice separately for the historical child.
- 2026-12-22 — Choice: T6, Validation reruns Check Once Built 4 in isolation after its first run failed during the initial paste while both viewer suites ran.

- 2026-12-22 — T7 accepted (band: self) at fb7a1add671105a8190fe98983b23c00109f2836. Independently reran 268 cases with 267 passes, zero failures and one existing Openbox skip. Check Once Built 4 passed with its original evidence and exact Stop assertions.
- 2026-12-22 — Choice: T7, `machine/test/service.test.js` uses a 5,000 ms landing deadline and 10 ms polling for this fixture. The existing two-observation guard and fake pane stay in use.
- 2026-12-22 — Choice: T7, `machine/test/kimi-turns.test.js` gives the two pending cases distinct instance IDs and uses pane generation 2 to require an explicit generation in each response.
- 2026-12-22 — Choice: T7, `machine/test/screen.test.js` wraps the existing logging shim and serves roster snapshots from a fixture-local set.
- 2026-12-22 — Choice: T7, `machine/test/win-service.test.js` keeps the existing environment-backed roster and updates it after an exact successful kill. The merge case invokes that shim before marking the old worker stopped.
- 2026-12-22 — Choice: T7, `machine/test/session-compaction.test.js` seeds a fixture-local roster, updates it in the recording tmux fake, and shares a synthetic instance and pane generation between the hub and machine records.

- 2026-12-22 — T8 accepted (band: self) at cd97a479f3cb8b93f3e643842a5915656753fc80. Independently reran all 87 native-runner cases and all 22 remote planning cases. The four mapper and designer launches passed while recovery remained available to supervising profiles.
- 2026-12-22 — Choice: T8, `machine/lib/native/tools.js` grants recovery explicitly at the supervising profile definitions so derived coordinator profiles inherit it through their existing composition.
- 2026-12-22 — Choice: T8, `machine/lib/native/tools.js` preserves recovery for the messaging profile because selection reserves that profile for leads, and restores the baseline inventory for the read-only profile.
- 2026-12-22 — Choice: T8, `machine/test/native-runner.test.js` uses a sub-lead for the existing recovery route and deduplication assertions and extends the established helper fixture with ordered allowlists and a direct recovery refusal.
- 2026-12-22 — Choice: T8, Validation ran the entire remote planning file directly on the host and compared restricted profiles against the passing baseline in memory.
