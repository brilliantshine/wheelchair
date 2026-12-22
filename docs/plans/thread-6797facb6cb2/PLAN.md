---
slug: thread-6797facb6cb2
status: ready-for-review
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

### S1. Keep the lead available during managed waits

- Give an eligible normal native lead typed start, read, and cancel operations for its own pre-push full test run and its PR-readiness poll. Use the current coordinator-shell checks for provider, local permission, enrollment, lead launch, checkout and branch. Allow one active managed command per lead launch. Use the existing full-run and PR wait entry points, exact commit and log identity, CI windows, coverage and verification gates. For helper results, yield after recording the expected attempt and use the existing result and failure notices. Keep general shell tools turn-scoped and preserve their current callers.
- Update the production lead instructions in `protocol/app/lead.md` wherever they direct a pre-push full run or a PR-readiness wait, including remediation and post-Done paths. An eligible lead starts the managed job, ends its turn, answers ordinary chat while the job runs, and reads its result on the completion notice. Tell leads to yield after recording a helper attempt whose existing result or failure notice will wake them. Align `protocol/app/repo-law.md` and CONTRIBUTING.md where their current waiting instructions conflict. Keep existing verification, push and readiness gates and the existing fallback when the tool is unavailable. Validate the assembled production lead prompt and tool availability alongside the scripted acceptance case.
- Run a managed full run in a dedicated machine-owned checkout pinned to the reserved SHA before the job enters the shared lock queue. Use the supported dependency setup and existing runner in that checkout. Keep the test checkout, logs and job identity distinct from the lead checkout and other attempts. Record coverage only from the matching job, exact commit and complete successful summary. Reclaim the checkout after process-tree exit and durable result capture. If isolation or required dependencies are unavailable, refuse the managed start and report the reason.
- The machine owns command execution and disposition. The hub owns the wait record, input order, completion wake and chat status. Register the exact launch and origin turn in the hub before spawning. Reserve each command against its workflow attempt, checkout, revision and immutable arguments before spawn. Retry with the same identity returns the existing handle. A mismatched retry is rejected. Uncertain launch reconciles the original attempt before another launch is possible.
- End the origin turn after registering and starting the job. Return job reads immediately. During handoff, queue user input for ordinary delivery and fence busy steering for that boundary. Reconcile any earlier reserved steering on its original launch. Preserve previously accepted input. After handoff settlement, deliver user inputs in order before an unreserved completion notice. A notice already reserved keeps its ordinary delivery order. Claude and Codex use ordinary input after settlement. Verify the typed tools are present on launch and resume before advertising managed commands.
- Journal the terminal result and relay it using the native replay and event spool. The hub saves the terminal transition and one logical private wake together before acknowledgment, with stable identifiers across retries. Completion before handoff settlement waits. A result read is repeatable. Keep the result and its completion ID recoverable until the workflow records the checkpoint. If a wake was accepted and the turn fails, is stopped, or settles without the checkpoint, mark the attempt interrupted. On the same launch, allow one recovery notice for that completion after the turn and receipt settle and queued user input gets its ordinary order. Persist the retry decision, give its delivery a distinct attempt ID, and reuse the same logical completion ID and result. Before any effect, the recovery turn checks existing receipts, Git and PR state and the saved workflow checkpoint. If the retry is exhausted or a prior effect remains uncertain, stop automatic notices and show that the workflow needs attention. User-directed recovery on that launch can read the same result. A replacement receives the result as history. Existing approval, Git, PR and verification checks still govern any next action.
- Healthy turn completion and ordinary replies leave the same authorized job running. Stop and Stop and send retain their turn semantics. Provide a separate job-bound cancel for an active managed job, with durable intent and observed result. Serialize cancellation with completion. Reattach across hub or machine-service restart to the original owner or its journal. Lead replacement, runner loss, session stop and Archive retire the old continuation and cancel its local work. A replacement gets disposition and applicable result evidence in history only. Archive fences new starts and wakes and keeps cleanup pending until proved. Verify process-tree cleanup, including the separate full-run groups and their TERM grace period. Admit a managed command only where supervision can provide that evidence. A stopped PR poll leaves hosted CI running. Refuse terminal takeover while a managed job or its completion checkpoint is pending, and serialize takeover with reservation and admission. Explain the reason at the takeover control and show Cancel for an active cancellable job.

### S2. Show what Wheelchair knows in thread chat

- The hub ties queued, sending or uncertain, and accepted states to the same user message ID and exact launch evidence. Equal text with different IDs stays distinct. Use the actual public transcript projection to prove a reply. Associate a reply with an individual input only when that exact turn and the public row are linked and the turn contains one uniquely bound input without a competing steer or private boundary. Where only the exact multi-input turn can be proved, report the reply at turn level. A receipt, tool event or settled turn alone is insufficient.
- Use existing chat, activity and delivery projections. Keep lead-specific activity and message status distinct from helper warnings. Project confirmed current managed-job activity across idle and active turns using the launch identity and time-limited contact evidence. Show known waits or holds, last confirmed activity, and bounded verified progress where present. Show missing contact when current activity cannot be confirmed. Quiet output can be displayed for a confirmed running test job. Keep credentials, command text, tool output, private input and internal events out of public projections. Apply the same visibility and identity rules across initial rendering, refresh and compact chat.

### S3. Return control when a lead cannot reply

- A matching resumable native hold uses existing keyed Resume. A supported pending-delivery candidate uses the current Retry delivery token. An eligible busy turn offers its keyed Stop or Stop and send. A stuck or ended lead uses the appropriate existing confirmed Restart. An idle lead with a recorded unkeyed native context-failure hold qualifies as stuck when the live launch still owns that hold. Offer confirmed Restart and recheck the exact hold at admission. With an ended lead and no admitted restart, show the approved disabled composer. Once a restart admits queued input, use the existing restart composer behavior. Show pending and uncertain outcomes explicitly. Never infer death from quiet activity or missing contact.
- Recheck live launch, turn, input and applicable reply or completion evidence before admitting recovery. Stale controls refresh without effect. Keep uncertain stop pending and reconcile it before releasing the queue. Preserve queued messages, uncertain attempted inputs, open cards and recorded decisions. Retry only proved-unsent or proved-no-effect input. Restart context explains any previously accepted or uncertain input and recorded decision without treating it as a new press. Reconcile prior effects through the existing receipt and relevant state before repeating any action. If reconciliation is inconclusive, surface that state and hold further effects.
- No automatic restart or resend. The feature applies to ordinary threads using the built-in runtime. Providers and roles without the managed command grant retain existing execution paths.

Update the thread and agent guide pages and the guide index for message status, Cancel test run and lead recovery.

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

- `node --test machine/test/native-runner.test.js machine/test/native-providers.test.js machine/test/runtime-stability.test.js`
- `npm --prefix viewer test -- test/app-native-pilot.test.js test/app-chat-sent.test.js test/app-native-history.test.js test/app-queue-watchdog.test.js test/app-live-restart.test.js test/app-restart-queue.test.js test/app-durable-lead-delivery.test.js test/app-archive-confirmed.test.js test/app-lead-succession-init.test.js test/pr-wait.test.js`
- `npm --prefix viewer run test:browser -- test/app-send-now.spec.js`
- Acceptance fixture starts an authorized managed full run with a barrier. Settle the handoff and keep the same process running across two status questions sent through ordinary chat. Assert a useful public reply before releasing the command, one process start, one logical result and no premature push or done. Also send both questions during handoff and check FIFO before an unreserved wake. Use a bounded fixture deadline after the scripted provider is available.
- Cover uncertain starts, duplicate terminal events, termination and reconnect, replacement and Archive, reply racing recovery, unavailable command authority, unsupported steering, equal messages, ambiguous reply attribution, hidden rows and refresh. Cover production prompt assembly, editing or switching the lead checkout during a reserved run, takeover admission, an interrupted completion after provider acceptance, and Restart for an unkeyed context-failure hold. Exercise helper yielding with the sandboxed Codex fixture.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | On configured Claude and Codex accounts that authorize managed commands, send a status question while the same managed test job runs. The lead answers before the job finishes and continues from its result without a duplicate effect. Use the scripted fixture for required ordering and failure coverage. | 1 |
| 2 | In Claude chat, check that an ordinary single-input reply is attributed using the exact public row after refresh and in compact chat. An ambiguous equal-text steer or a hidden reply earns no individual attribution. | 1 |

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

**State:** reserved

**Changed since Round 1:** Production lead instructions, isolated full runs, interrupted completion recovery, takeover admission, unkeyed-hold Restart, ended-lead composer, user guides and focused validation. The approved screens remain the design reference.

## Prior Work

## Implementation Tasks

## Log

Pending change approved in D12. After the review of the current revision, add a Spec item requiring the hub to refuse a new same-thread message to a worker whose session is confirmed stopped at admission, before storing the message or touching its queue. Return a clear refusal to the sender. Keep queueing for live workers, messages admitted before the stop, and same-ID replays of messages already admitted. Cover the stopped-before-send case, a live busy worker, and an admitted send replayed after stop in the existing hub delivery fixtures.

The map was checked against pinned local code. Its remote freshness check could not run because DNS resolution failed. The design comparison checked the outstanding reply, wait and recovery paths against current source. Test and provider validation remain for the build.
