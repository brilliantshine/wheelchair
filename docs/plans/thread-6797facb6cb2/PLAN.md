---
slug: thread-6797facb6cb2
status: approved
created: 2026-12-18
---

# Keep the lead responsive while work runs

Read IDEA.md for the confirmed goal and MAP.md for the delivery and runtime evidence.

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
  Start["Lead starts a managed test or readiness wait"] --> Yield["Lead ends its turn while the job continues"]
  Yield --> Chat["Lead can answer chat in a new turn"]
  Yield --> Result["Wheelchair saves the result and wakes the lead"]
  Result --> Next{"Next step recorded?"}
  Next -- Yes --> Continue["Settle the saved result"]
  Next -- No --> Attention["Show the saved result for review"]

  Send["Agent sends a helper message"] --> Ended{"Helper exit confirmed?"}
  Ended -- Yes --> Refuse["Tell the sender that the helper has ended"]
  Ended -- No --> Queue["Queue the message for delivery"]
  Queue --> Stop["If the helper ends, save what was left in its queue"]
  Stop --> Owner["Give the agent managing the work the saved messages"]
  Owner --> Decision["Ask the user when there is an action they can take"]
```

### S1. Keep the lead available during managed waits

- Give an eligible normal native lead typed start, read, acknowledge, and cancel operations for its own pre-push full test run and its PR-readiness poll. Use the current coordinator-shell checks for provider, local permission, enrollment, lead launch, checkout and branch. Allow one active managed command per lead launch. Use the existing full-run and PR wait entry points, exact commit and log identity, CI windows, coverage and verification gates. For helper results, yield after recording the expected attempt and use the existing result and failure notices. Keep general shell tools turn-scoped and preserve their current callers.
- Update the production lead instructions in `protocol/app/lead.md` wherever they direct a pre-push full run or a PR-readiness wait, including remediation and post-Done paths. An eligible lead starts the managed job, ends its turn, answers ordinary chat while the job runs, and reads its result on the completion notice. After finishing or durably admitting the next workflow step, it calls the managed job acknowledge operation with the completion ID and the durable workflow reference before ending the turn. The lead instructions enumerate the acknowledgment cases below and require checking remote state and the existing verification gates before continuing a publication that was interrupted. Tell leads to yield after recording a helper attempt whose existing result or failure notice will wake them. Align `protocol/app/repo-law.md` and CONTRIBUTING.md where their current waiting instructions conflict. Keep existing verification, push and readiness gates and the existing fallback when the tool is unavailable. Validate the assembled production lead prompt and tool availability alongside the scripted acceptance case.
- Run a managed full run in a dedicated machine-owned checkout pinned to the reserved SHA before the job enters the shared lock queue. Use the existing full-run runner with stable dependencies matching the reserved checkout. For Viewer, reuse a completed immutable dependency set keyed to the reserved package manifest, lockfile and runtime, or prepare one with `npm --prefix viewer ci` before starting. Reuse compatible installed browser binaries. Run managed full suites with the existing `WHEELCHAIR_NO_CACHE=1` switch because existing shared pass receipts do not identify the verified dependency set. Existing coverage reuse for a verified full-run summary remains governed by repo law. Do not use the canonical checkout’s mutable dependency symlink as coverage evidence. Keep the test checkout, logs and job identity distinct from the lead checkout and other attempts. Use only the matching job and a complete summary for the exact commit. Apply the existing gate to suite failures: a nonzero result earns coverage only after every failure is verified to match the comparison commit and recorded in `baseline.txt` beside that summary. A missing or incomplete summary earns no coverage. Reclaim the checkout after process-tree exit and durable result capture. If isolation or required dependencies are unavailable, refuse the managed start and report the reason.
- The machine owns command execution and disposition. The hub owns the wait record, input order, completion wake and chat status. Register the exact launch and origin turn in the hub before spawning. Reserve each command against its workflow attempt, checkout, revision and immutable arguments before spawn. Retry with the same identity returns the existing handle. A mismatched retry is rejected. Uncertain launch reconciles the original attempt before another launch is possible.
- End the origin turn after registering and starting the job. Return job reads immediately. During handoff, queue user input for ordinary delivery and fence busy steering for that boundary. Reconcile any earlier reserved steering on its original launch. Preserve previously accepted input. After handoff settlement, deliver user inputs in order before an unreserved completion notice. A notice already reserved keeps its ordinary delivery order. Claude and Codex use ordinary input after settlement. Verify the typed tools are present on launch and resume before advertising managed commands.
- Journal the terminal result and relay it using the native replay and event spool. The hub saves the terminal transition and one logical private wake together before acknowledgment, with stable identifiers across retries. Completion before handoff settlement waits. A result read is repeatable. Keep the result and its completion ID recoverable. The acknowledge operation persists the checkpoint for that completion ID after the owning lead turn reads the result and provides a durable workflow reference. Use the existing saved receipts for a next managed wait, a steps-only or remediation verifier started for the matching candidate, a remediation handoff, an applicable decision card or follow-up, or an accepted Done card for the matching PR and head. For a PR confirmed closed, the lead uses the acknowledgment operation with the closed-result disposition. The hub checks the exact stored PR URL, expected head and terminal closed observation from the managed result. It records one public status row saying the PR closed and settles the completion in the same save. Use a row built from those allowlisted fields, with an ID bound to the completion. Keep the private notice and its transcript private. A retry reuses the public row and receipt. For local remediation, the verifier receipt for the committed repaired candidate must name the failed revision as its focused-test picker base. Keep the default-branch merge base as the separate baseline comparison commit. A local edit or commit alone does not prove that remediation will continue. Check applicability to the same thread, originating launch, result revision or PR and the result-handling turn before accepting these existing receipts.
  Keep push and PR creation under the existing Git/PR flow. For a push driven by a managed result, pass the exact covered SHA and authorized destination to the existing push operation, with the usual non-force and verification gates. A push or PR creation result alone does not settle the completion. It stays open until the next managed readiness wait, verified terminal outcome or another matching workflow receipt above is durable. After interruption, inspect the actual remote ref and matching PR before any further write and resume from the step that remains. Retain the result and expected revision or PR association in attention if remote evidence is ambiguous or the next step has no matching receipt. A note or intent alone cannot create a continuation.
  If the workflow has no matching recorded action, leave the checkpoint open and follow the existing attention path when the turn settles. Repeating the same acknowledgment returns its receipt. A result lookup alone does not acknowledge it. Recording the next step can mean that a failed check was handed to remediation, with no push required. Allow one additional delivery attempt for this completion notice after a definitive unsent or retryable no-effect receipt. Save its attempt count before dispatch, keep the same logical completion ID, and use a fresh transport submit ID after a proved terminal refusal. Reconcile any uncertain attempt before sending again. If the retry is used up, delivery is permanently refused, or an accepted turn fails, stops or settles without acknowledgment, reconcile any in-flight delivery and keep uncertain receipt evidence. Then durably retire automatic continuation for that job and remove its notice from the ordinary deliverable queue in the same transition. Retain the result, original notice and receipt evidence outside the queue head, and show that the result needs attention in chat. Keep applicable existing delivery fences while a receipt is genuinely pending. A failed or retired completion notice cannot block later user input. Provide a job-bound action to ask the lead to review the saved result through ordinary delivery. A later lead turn can also read that result. Before any effect, reconcile the prior checkpoint, delivery and applicable Git or PR state. If the effect remains uncertain, keep that effect held and expose its status. A replacement receives saved evidence in its restart history. Existing approval, Git, PR and verification checks still govern any next action.
- Healthy turn completion and ordinary replies leave the same authorized job running. Stop and Stop and send retain their turn semantics. Provide a separate job-bound cancel for an active managed job, with durable intent and observed result. Serialize cancellation with completion. Reattach across hub or machine-service restart to the original owner or its journal. Lead replacement, runner loss, session stop and Archive retire the old continuation and cancel its local work. A replacement gets disposition and applicable result evidence in history only. Archive fences new starts and wakes and keeps cleanup pending until proved. Verify process-tree cleanup, including the separate full-run groups and their TERM grace period. Admit a managed command only where supervision can provide that evidence. A stopped PR poll leaves hosted CI running. Refuse terminal takeover during managed execution or while an automatic completion notice is active or being reconciled. Serialize takeover with managed admission. Once automatic continuation is durably retired and no delivery is in flight, release the takeover fence even if an effect remains uncertain. Keep the uncertainty and effect guard visible and intact. Explain the reason when takeover is blocked and show Cancel for an active cancellable job.

### S2. Show what Wheelchair knows in thread chat

- The hub ties queued, sending or uncertain, and accepted states to the same user message ID and exact launch evidence. Equal text with different IDs stays distinct. Use the actual public transcript projection to prove a reply. Associate a reply with an individual input only when that exact turn and the public row are linked and the turn contains one uniquely bound input without a competing steer or private boundary. Where only the exact multi-input turn can be proved, report the reply at turn level. A receipt, tool event or settled turn alone is insufficient.
- Use existing chat, activity and delivery projections. Keep lead-specific activity and message status distinct from helper warnings. Project confirmed current managed-job activity across idle and active turns using the launch identity and time-limited contact evidence. Show known waits or holds, last confirmed activity, and bounded verified progress where present. Show missing contact when current activity cannot be confirmed. Quiet output can be displayed for a confirmed running test job. Keep credentials, command text, tool output, private input and internal events out of public projections. Apply the same visibility and identity rules across initial rendering, refresh and compact chat.

### S3. Return control when a lead cannot reply

- A matching resumable native hold uses existing keyed Resume. A supported pending-delivery candidate uses the current Retry delivery token. An eligible busy turn offers its keyed Stop or Stop and send. A stuck or ended lead uses the appropriate existing confirmed Restart. An idle lead with a recorded unkeyed native context-failure hold qualifies as stuck when the live launch still owns that hold. Offer confirmed Restart and recheck the exact hold at admission. With an ended lead and no admitted restart, show the approved disabled composer. Once a restart admits queued input, use the existing restart composer behavior. Show pending and uncertain outcomes explicitly. Never infer death from quiet activity or missing contact.
- Recheck live launch, turn, input and applicable reply or completion evidence before admitting recovery. Stale controls refresh without effect. Keep uncertain stop pending and reconcile it before releasing the queue. Preserve queued messages, uncertain attempted inputs, open cards and recorded decisions. Retry only proved-unsent or proved-no-effect input. Restart context explains any previously accepted or uncertain input and recorded decision without treating it as a new press. Reconcile prior effects through the existing receipt and relevant state before repeating any action. If reconciliation is inconclusive, surface that state and hold further effects.
- No automatic restart or resend. The feature applies to ordinary threads using the built-in runtime. Providers and roles without the managed command grant retain existing execution paths.

Update the thread and agent guide pages and index for message status, Cancel test run, lead recovery, reviewing saved results and the helper recovery status. Use existing chat action and agent status treatments for the added action and status.

### S4. Prevent and recover undeliverable helper messages

- For an ordinary same-thread agent message, resolve the exact destination at admission. Before storing a new card or queue entry, refuse a send to a non-lead helper with proven terminal state and return a clear failure naming the recipient. Use the native terminal receipt or confirmed runner exit for the exact launch. For a legacy helper, use the existing exact-session machine check showing it is no longer running. For these helper stops, the machine must obtain exit proof before stopping an active message-start chain, clearing submit or tool state, finalizing message delivery, retiring the checkout or committing stopped status. Lead Restart and Archive retain their existing admission and pending-stop contracts. Until then return the pending outcome with the original launch identity. The hub must preserve live, turn and queue state until that proof or a confirmed cancellation before launch. A local stopped flag, a pending stop or missing machine contact alone does not prove exit. A helper that was explicitly cancelled before launch can use its confirmed cancellation. Include locally stopped helpers with unresolved queues in the existing roster reconciliation until exact stop evidence is saved or an exact positive machine observation confirms the same launch is still running. On that observation reconcile the failed stop, restore its live eligibility, and resume delivery when ordinary gates permit. While confirmation is pending, keep the entries under their original session and do not infer a lost delivery. Preserve queueing for live busy helpers and replay receipts for already admitted sends. Serialize admission with the proven stop or exit transition.
- On proven terminal state, durably capture the remaining queue in order before retiring entries from delivery. Reuse an existing entry ID or assign and persist a distinct recovery ID on first capture for entries without one. Keep duplicate text as distinct items. Classify known undelivered and uncertain attempted delivery using available receipts. Keep provenance and proven card links, and show unavailable links as unknown. A saved result stays durable even if its notice was undelivered. Apply the same capture rule to late internal events or result notices for the retired helper.
- Have one private recovery record per ended helper with item-level outcomes and an outstanding notice for the current owner. Choose the live starter first, then the nearest live supervising agent in the recorded starter chain, then the active thread lead. With no live owner, preserve unresolved items for the lead’s restart context. A delivered notice is not a settlement. Add authenticated `wc.js session recovery read` and `wc.js session recovery settle` operations scoped to this record and its current owner. The latter binds each item's disposition and owner revision. Accept stale or handled with a reason, escalation linked to the existing decision card, or handoff to a live replacement verified against the thread's saved task and replacement attempt. Admit a handoff through the settle operation so the hub records the handoff receipt and queues the replacement context together. Bind both to the recovery item and destination, return the same receipt on an exact retry, and require a successor to reconcile an existing receipt before acting on that item. If ownership changes before settlement, send the new owner the unresolved items. If new items arrive after a notice, make those items available through one coalesced update. Persist the owner and coverage of each notice so retries, late data and repeated exits do not duplicate work. Never deliver recovered instructions as new commands. Define the recovery command syntax and receipt semantics once in `protocol/app/cards.md`. Have `protocol/app/lead.md` and `protocol/app/sub-lead.md` reference that contract, and give other eligible owners the same read-and-settle instructions through the private notice. If an owner settles the notice turn without handling its items, send one reminder through existing quiet-turn handling. If the reminder turn also settles without an outcome, or a notice or reminder is definitively refused before a turn starts, preserve the unresolved items, settle the unusable notice outside the delivery queue, and advance custody to the next live supervisor once. If no higher owner is reachable, keep the work available in the lead’s recovery state and restart context. An uncertain notice is reconciled before sending it to another owner. When the lead owns unresolved recovery, keep the pending work visible in agent details and use existing lead controls if the lead becomes unavailable. Ask the user only for a concrete decision or available recovery action.
- In agent details show recovery status while a helper’s stopped queue is privately owned. Route ended-queue and reasoned helper-exit notices through the existing private owner route, with any actionable escalation kept available. Show a user prompt when the owning agent needs a concrete decision or the lead itself needs an available recovery action. Keep existing live-stall and lead recovery behavior.
- Extend `viewer/test/app-hub-delivery.test.js` and `viewer/test/app-queue-watchdog.test.js` for sends before and after confirmed stop, a failed legacy kill through the machine stop handler with submit and tool state intact, then an exact `running:false` reconciliation or an exact still-running observation that restores delivery, late sends to a sub-lead, replay across stop, separate equal-text entries with no IDs, preserved results, uncertain delivery, owner exit after acceptance or after a committed handoff, reminder, terminal notice refusal and escalation, a late item after settlement, restart and duplicate stop events, and both ended-helper warnings yielding to private ownership.

### Mockups

| Path | Screen | Size |
|---|---|---|
| `docs/plans/thread-6797facb6cb2/artifacts/mockup-running-mobile-v2.html` | Replied · test run active · mobile | 390 × 844 |
| `docs/plans/thread-6797facb6cb2/artifacts/mockup-running-desktop-v2.html` | Replied · test run active · desktop | 1280 × 800 |
| `docs/plans/thread-6797facb6cb2/artifacts/mockup-accepted-mobile-v2.html` | Accepted · lead responding · mobile | 390 × 844 |
| `docs/plans/thread-6797facb6cb2/artifacts/mockup-accepted-desktop-v2.html` | Accepted · lead responding · desktop | 1280 × 800 |
| `docs/plans/thread-6797facb6cb2/artifacts/mockup-unavailable-mobile-v2.html` | Lead unavailable · mobile | 390 × 844 |
| `docs/plans/thread-6797facb6cb2/artifacts/mockup-unavailable-desktop-v2.html` | Lead unavailable · desktop | 1280 × 800 |

### Validation

- `node --test machine/test/native-runner.test.js machine/test/native-providers.test.js machine/test/runtime-stability.test.js machine/test/service.test.js`
- `npm --prefix viewer test -- test/app-native-pilot.test.js test/app-chat-sent.test.js test/app-native-history.test.js test/app-queue-watchdog.test.js test/app-hub-delivery.test.js test/protocol-rules.test.js test/app-live-restart.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-archive-confirmed.test.js test/app-lead-succession-init.test.js test/pr-wait.test.js`
- `npm --prefix viewer run test:browser -- test/app-send-now.spec.js`
- Acceptance fixture starts an authorized managed full run with a barrier. Settle the handoff and keep the same process running across two status questions sent through ordinary chat. Assert a useful public reply before releasing the command, one process start, one logical result and no premature push or done. Also send both questions during handoff and check FIFO before an unreserved wake. Use a bounded fixture deadline after the scripted provider is available.
- Cover uncertain starts, duplicate terminal events, termination and reconnect, replacement and Archive, reply racing recovery, unavailable command authority, unsupported steering, equal messages, ambiguous reply attribution, hidden rows and refresh. Cover production prompt assembly, editing or switching the lead checkout during a reserved run, takeover admission, an interrupted completion after provider acceptance, acknowledgment after Done, steps-only verification, closed-PR status, and local remediation verifier admission; interruption after remote push and after PR creation, with resume from observed remote state and no premature acknowledgment, an exact-SHA managed push, and private closed-result prompt with one public status row across retries; acknowledgment with no matching receipt, user delivery after retiring a failed notice, terminal delivery refusal and exhaustion of the single retry before acceptance, and Restart for an unkeyed context-failure hold. Exercise helper yielding with the sandboxed Codex fixture.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | On configured Claude and Codex accounts that authorize managed commands, send a status question while the same managed test job runs. The lead answers before the job finishes and continues from its result without a duplicate effect. Use the scripted fixture for required ordering and failure coverage. | 1 |
| 2 | In Claude chat, check that an ordinary single-input reply is attributed using the exact public row after refresh and in compact chat. An ambiguous equal-text steer or a hidden reply earns no individual attribution. | 1 |
| 3 | With matching shared cached passes available, start a managed full run and confirm browser and non-browser suites execute in the reserved checkout. | 4 |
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

**Capped candidate:** `e6d3747fdf49aa5081ff4dafcdc3522dc8f08fed`. S1–S4 and approved mockups. No unresolved blocking or major findings after the saved fixes. Carry Check Once Built items 1–4 into verification. Move to build accepted in D18. Approval candidate is the committed approved Spec including its flow diagram and carried checks. Capped choice card `869940bf-8804-4294-4bc1-975fdf4c191d`.

## Prior Work

## Implementation Tasks

## Log

Investigated 23 saved ended-agent warnings across four threads. Five had direct messages sent after recorded shutdown, and 22 were dismissed. Historical queue compaction limits attribution of individual messages. D12 and D13 are incorporated in S4.

The map was checked against pinned local code. Its remote freshness check could not run because DNS resolution failed. The design comparison checked the outstanding reply, wait and recovery paths against current source. Test and provider validation remain for the build.
