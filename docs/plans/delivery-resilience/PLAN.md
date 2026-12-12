---
slug: delivery-resilience
status: implementing
created: 2026-12-12
---

# Keep one stuck thread from delaying the others

Read [IDEA.md](IDEA.md) for the agreed scope and [MAP.md](MAP.md) for the current paths and incident evidence.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough mode and the confirmed idea. | The user approved the scope and the two-thread recovery check. | user |
| D2 | Use the current queue status area for delivery text and a conditional Retry delivery control. A separate mockup is unnecessary for this small visible change. | People can see and act on the affected queue entry in its existing location. | defaulted |
| D3 | Keep the historical Mockups finding open unless recorded evidence establishes a cause. | The elapsed time is consistent with exhausting the relay retry window. The available logs cannot identify the failing hop or tie the launch and verifier report to one cause. | defaulted |
| D4 | Scope coordination to the delivery and launch entry points. | A general lock rewrite would affect routes outside the reported failures. | defaulted |
| D5 | Keep the five-second background relay limit and the existing ninety-second launch budget, measured as elapsed time. | Absolute deadlines cap the final attempt and cover a response that never finishes. | defaulted |
| D6 | Preserve the tracked prompt dependency and handle journal-backed reports with thread-local retry. | A durable staged clear can require a later open, and journal-backed reports can stall across threads just like ordinary cards. | review-round-1 |
| D7 | Move usage follow-up outside intake. Reconcile exact ready and completion evidence, and let each timer tick admit newly eligible work outside any already blocked key. | The event can be saved without waiting on unrelated launches, inventory, locks or submits. | review-round-1 |
| D8 | Replay an admitted attempt outcome after exit and check missing report source separately from delayed intake. | The roster can change before a retry, and the newly confirmed missing Codex association is earlier than comparison intake. | review-round-1 |
| D9 | A durably staged prompt clear stops occupying the outbound head. | The hub has kept the clear and will match it if the open arrives. The machine retains the original receipt work without delaying unrelated events. | review-round-2 |
| D10 | Save pending quota attribution and verifier extraction before acknowledging their events. | Each can resume on its own after a restart. Launches that share the pending quota still need its decision. | review-round-2 |
| D11 | Historical attempt IDs cannot create a fresh launch merely because the receipt predates the upgrade. | The saved session can prove the old outcome, and ambiguous historical records require a refusal. | review-round-2 |
| D12 | Separate deferred machine completion proof from deferred hub report extraction. Both use exact source evidence. | A legacy Codex Stop can arrive before the rollout is available, and the last answer in a later transcript can belong to a different turn. | review-round-3 |
| D13 | Split missing verifier report recovery into a dependent follow-up. | Keep the worker-launch investigation and queue fixes here. Carry the exact report source, deferred Stop, and authorized verifier replacement work to the approved child. (review card f5e1373c-8eec-4721-a8b8-223c5e422cdd) | idea-change |
| D14 | Keep ordinary report lookup durable in the parent. | A completion can identify the report without carrying its text. The saved work lets a restart finish that lookup after acknowledgment. | review-round-5 |
| D15 | Bind an ordinary report to its completion before running a background transcript read. | A transcript can hold later answers for the same session. | review-round-6 |
| D16 | Split deferred transcript-backed report lookup into a dependent follow-up. | Keep the ordinary bounded transcript read in this PR. The follow-up owns correct turn selection, source offsets and restartable reads. (review card 4b4fa5d3-1edc-4a91-a387-c2e13ca3f410) | idea-change |

## Spec

```mermaid
flowchart LR
  A[Thread A saves queued work] --> AT[Thread A delivery times out]
  AT --> AW[Keep the first item queued for retry]
  AW --> AR[Confirm the first item and continue in order after recovery]
  B[Thread B saves queued work] -->|Ready notice arrives| BR[The app saves and acknowledges the notice]
  B -->|Ready notice is missing| BC[Check the machine still has the same lead ready]
  BR --> BM[Thread B receives its first message]
  BC --> BM
```

### 1. Isolate machine event and card delivery

- Give each thread a single in-flight delivery per spool kind. Use bounded concurrency across threads and give an eligible thread a turn even when another has a long queue. A retryable failure keeps the exact file and delivery identity, pauses later same-kind work for that thread, and releases capacity. Keep the existing retry cadence or a bounded backoff. Keep a five-second wall-clock limit for a background request, including partial responses. Let an unused slot pick up another eligible thread immediately. Cycle fairly among eligible thread heads, allow at least two independent thread heads to be active, cap work scheduled per pass, and leave an unsent file durable for the next wake. Preserve the direct-card timeout and receipt contract.
- Preserve per-thread ordering across spool files, new relay calls and restart recovery. Use the stored or authenticated owner, with an isolated fallback for older files whose owner cannot be recovered. Keep existing event-versus-card causality rules, rejection paths and private evidence handling. Validate old on-disk entries as well as current ones.
- A tracked prompt clear stays durable under its original delivery ID until the hub confirms it was applied or superseded. A positive staged receipt from the hub moves further receipt work out of the ordinary outbound FIFO. Persist that state so restart preserves ordering. Retry the original clear with bounded effort, allowing the matching prompt-open and unrelated events to proceed in their own existing order. Match the same session, prompt identity and generation where available. If the open never arrives, keep the clear pending without fabricating an applied receipt or lifting an existing permission hold. A replay after a match must return the terminal receipt for the original clear. Test clear-before-open, a lost receipt or restart, an unrelated prompt, and an open that never arrives.
- Enqueued cards and immediate callers for the same thread must share ordering and in-flight protection with the drain. A queued card may wait behind older cards for its own thread. Synchronous-only cards fail truthfully if an older card in that thread remains pending or a receipt cannot be obtained. A different thread's queued card or comparison result cannot block them. Apply the same cross-thread isolation to comparison worker results already in the journal, preserving exact result identity, same-thread order and atomic receipt binding. With pending journal reports for A and B, stall A’s relay and verify that B obtains a receipt and A can later replay without duplicate intake. Keep comparison verifier registration and delayed transfer working for reports already selected. Missing-source extraction and verifier replacement go to the follow-up.
- Validate with the machine service fixtures. Add focused coverage in `machine/test/service.test.js` for legacy files, same-thread ordering, fast progress across threads, synchronous-only receipts and duplicate intake after a lost response.

### 2. Record hub events before running follow-up delivery

- Keep intake authority, stale-event fencing, durable state/delivery-id writes and response fields inside event intake. Return acknowledgment after durable intake. Schedule downstream machine submits outside the intake request. Take the thread lock for admission and settlement, and release it during machine I/O where a guarded submission receipt or exact reservation can fence retries. A slow submit cannot inherit the intake lock, monopolize the retry pass, or block the durable acknowledgment of a subsequent eligible event. Leave unrelated lock users unchanged. Keep existing report authority and delivery contracts. A reviewer, researcher or verifier completion that requires a transcript still uses the current bounded lookup during intake, before the durable acknowledgment. Keep its result and delivery identity atomic, then wake outbound delivery outside the request. A completion that carries usable report text needs no transcript read. The machine queue still isolates this bounded intake work to its own thread. Moving transcript reads to durable background work and recovering a missing source are approved follow-ups.
- Reading-bearing events save their exact authenticated evidence as part of durable intake. For quota evidence that needs a fresh inventory, save the pending attribution with the delivery identity, machine, account or pool, observation time and applicable sign-in generation. Keep the event’s existing local safety holds. Before acknowledgment, publish the pending attribution to the launch eligibility checks for its exact canonical machine, account, pool and sign-in generation, including queued starts and a last check at admission. Rebuild those holds from saved pending work before admitting matching launches after restart. Unrelated scopes remain eligible. Release the hold only after current attribution is durably recorded, fresh evidence proves the pending attribution no longer applies, or the pending event’s own limit or retry deadline has passed and current authoritative quota evidence makes the scope eligible. For a missing limit, use the existing bounded retry-hold deadline derived from this event’s observation time. A reset or apparent headroom from an older reading cannot clear the pending hold. Test an older quota reset that occurs before the pending event’s own later limit. Verify attribution in background against the exact source machine and current generation before recording quota effects, with existing stale and conflict checks and durable retry after restart. A duplicate event must not charge twice. Wake the waiting-launch pass separately from the event receipt. Neither an unrelated waiting launch nor an unavailable inventory endpoint may delay a saved event’s acknowledgment.
- The roster and delivery wakes use keyed in-flight work. Timer ticks continue admitting eligible work for other machines or threads while an older job is waiting on a lock or I/O. Preserve per-key serialization, bounded concurrency and bounded wait. Test with B made eligible after the first tick while A remains stalled. Use durable queue state and the existing retry pass so a crash between save and wake cannot strand work. Re-read the current target and queue entry before use. Preserve receipt-dependent prompt and structured completion semantics, and existing holds.
- Ready recovery uses the existing machine roster poll. Act only on fresh, managed and positively running evidence for the exact current launch and pane. Recheck under the hub's thread mutation boundary, sharing normal ready transition checks or factoring a safe shared subset. Honor startup ownership, switch, restart, supersession, handoff, archive and comparison gates. Run the existing fresh-launch idle transition when the saved current launch proves it had no initial prompt (`first_message === false`) and no turn has begun. For a launch with initialization or a running turn, require matching completion evidence to release normal delivery. Never restart initialization as a side effect. Progress for one busy or locked thread must not stop roster recovery for other threads or machines. The normal ready notice remains the fast path. Older machines without sufficient identity evidence continue to rely on that path.
- Validate the hub with the durable admission, durable lead delivery and comparison verifier delivery test files. Add an isolated real-machine/real-hub path based on the comparison integration fixture. Force a retryable failure or timeout in thread A and let thread B start and receive its first message while A remains stalled. Release A, replay a delivery already recorded before its acknowledgment was lost, and assert that A's queued entries apply in order once. Drop B’s ready notice in a separate case with a fresh Claude lead and no startup prompt, and require the first queued user message to arrive. Include a launch that does have an initial turn, stale or ambiguous evidence, archive/succession fences, and the reading-bearing receipt cases. Hold attribution pending across a restart and show that a launch for the matching quota stays waiting as an unrelated launch proceeds. Keep the existing report retry, timeout and no-report tests. Include a report-bearing completion using the existing bounded read and show an unrelated thread can receive its acknowledgment independently.

### 3. Show and retry a stuck delivery

- Display starting, working and delayed delivery distinctly in the existing queue status area. Use current activity evidence for Working. When the hub sees an unfinished turn but independently matched completion evidence for that exact launch, pane and turn shows it ended, show delivery delayed for its queued head even before the first submit attempt. The completion mismatch is sufficient evidence for this status, while admission continues to honor the normal turn-ended gate and other holds. Reuse the structured completion, submit receipt or idle-recovery proof available for the connector. A bare idle bit or a stale snapshot cannot complete a newer turn or bypass a hold. Also show delayed delivery for a blocked eligible queue head or a verified ready discrepancy. Permission prompts, account limits, review holds, and intentionally buffered messages retain their own explanations. Allow two normal roster poll intervals for startup. For an ordinary eligible queue head without a ready or completion mismatch, show delayed only after a failed delivery attempt or when its receipt wait exceeds the configured deadline. Preserve the normal queued state while a valid blocker exists. Expose only the minimal user-safe status and retry eligibility in polls.
- Offer **Retry delivery** only for a specific eligible head or a confirmed readiness discrepancy with safe recovery. Recheck current ownership, generation, holds and the exact delivery on the authenticated user route. Coalesce repeated clicks, retain the same submission identity, and use the existing readiness reconciliation or submit path. A stale or already resolved click reports current state. Preserve order, attachments and take-back behavior. Unknown input outcomes stay under the existing receipt safeguards. Update the relevant guide and its index.
- Add a browser assertion for a genuinely running lead versus a completed lead whose turn-end delivery is stalled, and for the enabled action and resolved/no-op states. Include queued attachments in the service-level verification.

### 4. Bound and diagnose launch retries

- Record the evidence and limits of the Mockups diagnosis from MAP.md. Add narrowly scoped timing at the machine forwarding, hub admission/lock wait and machine-start boundary, with the action, attempt identity, elapsed time and outcome. Emit bounded diagnostics without credentials, brief contents, prompts, report bodies or attachment metadata. Distinguish absent receipt, queued admission, slow downstream operation and a terminal refusal. Keep normal traffic quiet.
- Give one authorized launch attempt one in-flight admission across relay retries, keyed by its existing attempt identity and bound to the authorized caller and requested launch. Concurrent copies observe the same outcome or a bounded pending response, with the current machine launch and quota fences retained. Reconcile an ambiguous timeout with exact machine evidence before starting again. Keep definitive refusals and comparison intake guards. Save an admitted attempt outcome durably under its exact request binding before treating it as complete. Same-ID retry returns the recorded outcome even after the worker ends, including an ended status. A changed request under the same ID is refused. On upgrade, inspect the existing session history for the same caller and attempt ID before any new admission. Replay the historical outcome when the saved record proves the binding. If the ID was used but the historical binding is incomplete or ambiguous, refuse without making a worker. A candidate with a saved unanswered start keeps the existing reconciliation path. Intentional replacement uses a fresh attempt ID through the current authorization and replacement rules. Use one ninety-second wall-clock budget for caller-visible launch retries across the CLI and machine relay, including backoff and the last transport attempt. Preserve exact-attempt resumability for starts that have already entered the machine. Stop waiters after their deadline or disconnect while keeping any admitted launch recoverable by the same attempt. Keep the admission change scoped to launches.
- In isolated services, delay hub admission in one case and machine start in another. Drop a launch reply and retry with the same authorized attempt. Assert one worker and worktree, correct replay even after worker exit, and safe replay or refusal for a used pre-upgrade ID. Confirm that hop diagnostics identify both injected delays independently.
- Compare other-thread and current-machine evidence with the saved incident. Document the Mockups recovery procedure using its saved attempt IDs and exact roster and receipt checks. The Mockups worktree and its existing authorization remain with that thread.

### Focused validation

Run these commands from the repo root. The new tests live in the named existing suites. Run the additional focused commands from `node test-support/pick-tests.js --base <comparison-commit>` for the final implementation diff.

```bash
bash machine/test/run.sh machine/test/service.test.js machine/test/lead-input.test.js machine/test/comparison-launch.test.js machine/test/comparison-worker-results.test.js machine/test/comparison-runtime.test.js
npm --prefix viewer test -- test/app-durable-delivery-admission.test.js test/app-durable-lead-delivery.test.js test/app-comparison-verifier-delivery.test.js test/app-comparison-fallback.test.js test/app-report-retry.test.js
npm --prefix viewer test -- test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-polling-index.test.js
npm --prefix viewer run test:browser -- test/app-threads.spec.js test/app-chat-stability.spec.js
git diff --check
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Hold thread A's submit or lock across multiple timer ticks. Make B eligible after the first tick starts. While A is still held, B recovers the dropped ready and receives its first queued message. | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `8e0e32e7ee08f576afbb2e99f6976fc7778cc9ca`. **Outcome:** unclean.

**Changed since Round 0:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A stalled turn-end event makes a finished lead look like it is working. | upheld | `canDeliver` in `viewer/app/sessions.js:1362` requires hub turn completion and `viewer/app/status.js:47` reads the same state. Revise delayed status to accept independently matched current-turn completion evidence and test the stalled-event state. |
| Intent | major | A reading-bearing event awaits unrelated waiting launches before receipt. | upheld | `viewer/app/hub.js:368` awaits `retryWaiting`, which acquires other thread locks and can launch sessions. Move this wake after acknowledgment and cover it in an isolated test. |
| Intent + Mechanics | major / blocking | Ready recovery can leave a fresh lead without any turn-end event to release its first message. | upheld | `markIdleIfFresh` at `viewer/app/sessions.js:1147` relies on `first_message === false`. Upheld as blocking because a plain fresh start otherwise has no turn to release its queue. Reuse that transition for proven fresh leads and check first-message delivery after dropping ready. |
| Intent + Mechanics | major | An ended session can fall through to another launch on replay of its attempt ID. | upheld | `viewer/app/sessions.js:3058` considers live or unanswered attempts. Preserve a terminal outcome for replay and test a lost reply followed by session exit before the same-ID retry. |
| Intent + Mechanics | minor | Focused validation misses adjacent suites selected for these files. | upheld | `test-support/test-map.json:61` and `:73` select additional machine comparison and hub fallback checks. Add the mapped focused tests and run the picker against the implementation diff. |
| Mechanics | blocking | A staged tracked prompt clear would block its own matching prompt-open. | upheld | The machine retains the clear at `machine/service.js:4447`; the hub records the prerequisite state at `viewer/app/lead-input.js:1289` and `:1364`. Preserve that dependency exception and replay the original ID. |
| Mechanics | major | Third-party quota events can wait for all registered machines before the event is saved. | upheld | `viewer/app/sessions.js:2543` calls `viewer/app/usage.js:770`, whose fresh inventory probes all machines at `:808`. Persist exact event evidence and its local fence before acknowledging. Verify attribution outside intake. The shared waiting-launch delay is recorded in the Intent finding. |
| Mechanics | major | Already-journaled worker results serialize across threads. | upheld | `machine/service.js:4379` awaits each pending result in one loop. Require isolation for journal-backed retries and prove it with a pending report on each thread. |
| Mechanics | minor | An in-flight tick may suppress subsequent global timer ticks. | check-once-built | The new outcome is recorded in Check Once Built 1. `viewer/app/hub.js:157` identifies the existing guard. |

### Round 2 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `2e6c362a6f16ab7242a3dc8f7591cb7355c37b0e`. **Outcome:** unclean.

**Changed since Round 1:** Prompt-clear prerequisites and journal report scheduling. Event acknowledgment, usage attribution, repeating wakes, and ready or completed-turn evidence. Terminal launch replay, verifier source association and focused coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Acknowledging a verifier Stop before its transcript is available can strand report extraction. | upheld | `viewer/app/sessions.js:1111` returns without selecting a report and `:2323` short-circuits a recorded delivery. Require durable extraction work under the original identity, with an exact source boundary and the existing acceptance guards. |
| Intent + Mechanics | minor | The failed-attempt threshold contradicts the completed-turn status when there was no submit attempt. | upheld | `viewer/app/sessions.js:1362` gates the first attempt on hub turn completion. Make matched completion evidence an independent trigger for delayed status and keep the failure threshold for ordinary eligible submissions. |
| Mechanics | major | A waiting launch can use stale quota while matching attribution is pending. | upheld | `viewer/app/usage.js:653` uses recorded quota and `viewer/app/sessions.js:3477` can use it for a launch. Fence the exact pending quota scope before acknowledgment until attribution is settled. |
| Mechanics | major | A pre-upgrade ended attempt can fall through to new admission. | upheld | `viewer/app/sessions.js:3058` looks only at live and unanswered attempts. Treat historical same-ID evidence as already used even if its binding cannot be reconstructed. |
| Mechanics | major (rare path reported) | A staged prompt clear whose open was never spooled can indefinitely block later work. | upheld | `machine/service.js:4848` persists the prompt before publishing it. A single process exit can leave this state with intact durable files. Keep staged receipt follow-up separate from the ordinary FIFO, preserving the existing prompt hold. |

### Round 3 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `c9bc17857aeaf6ffea6427a60fc3af11ede919d9`. **Outcome:** unclean.

**Changed since Round 2:** Staged prompt receipt follow-up, matching quota admission hold, completed-turn status threshold, legacy launch replay and durable verifier report extraction.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Report extraction can still fetch a transcript before acknowledging the event. | upheld | `viewer/app/sessions.js:1092` can spend up to four seconds on machine I/O inside event intake. Persist pending extraction based on the event alone and fetch only in background. |
| Intent | major | A recovered transcript can mix the original verifier completion with a later answer. | upheld | `connectors/codex/hub.js:194` reads the last assistant answer in the supplied text. Require a positively matched turn or bounded segment and leave ambiguous work unresolved. |
| Mechanics | major | Legacy Codex can discard a verifier Stop before the hub can save it. | upheld | `connectors/codex/machine.js:502` returns ignored when the rollout is absent and `machine/service.js:4656` propagates that result. Retain the proven hook in the existing deferred spool on this temporary condition. |
| Mechanics | major | A previously recorded quota reset can release a pending newer limit early. | upheld | `viewer/app/agy-usage.js:90` uses existing recorded windows and holds. Require the pending event’s own timing as part of the release decision. |

### Round 4 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `d85efae2aa78e3bc09eb16d52076ed1ce8152384`. **Outcome:** unclean.

**Changed since Round 3:** Deferred machine verifier Stop, local-only hub intake and exact report turn matching, pending quota release deadlines, and matching validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent + Mechanics | major | An unresolved extraction has no demonstrated authorized recovery path for the affected build. | upheld | `viewer/app/comparison-rounds.js:68` requires explicit blocked replacement, and `viewer/app/comparison-workflow.js:36` requires authoritative blocked status or outcome from the prior verifier. Moved to the approved child. It will establish and test a recovery transition with evidence retention, without treating a missing report as a verdict. |
| Mechanics | minor | Bound Codex rollout becomes unreadable before the Stop can be prepared. | check-once-built | Move this check to the child: receive a legacy Codex verifier Stop while its bound rollout is unreadable, keep it durable through restart and forward it once when its exact turn can be verified. `connectors/codex/machine.js:290,519` identifies the empty read. |

### Round 5 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `6486edb680da6a845f08015ae02cbc557b52a621`. **Outcome:** unclean.

**Changed since Round 4:** The approved split moves missing verifier report and replacement work to its child. The parent retains event acknowledgment, ordinary report transfer, and the worker-launch diagnosis and safe retry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent + Mechanics | major | Ordinary reports with an available transcript need durable extraction after event acknowledgment. | upheld | Pi completion at `connectors/pi/machine.js:188` carries the entry ID rather than report text. The bounded read in `viewer/app/sessions.js:1092` must run after intake from a saved, exact work item. Keep the ordinary available-source path inside this plan, and test restart after acknowledgment. |

### Round 6 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `20bdc4ec25e825da35a7e0398849761d6e472ee4`. **Outcome:** unclean.

**Changed since Round 5:** Durable ordinary report lookup and exactly-once restart coverage for available transcript sources. The missing-source recovery split is unchanged.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent + Mechanics | major | An ordinary report lookup can read the wrong answer from a valid transcript after a later turn. | upheld | `viewer/app/chat.js:31` can fetch the full transcript, and `connectors/claude/hub.js:77` takes the last answer supplied. Bound ordinary lookups to exact completion evidence before selecting a report and test a later turn in the same transcript. |
| Mechanics | minor | Duplicate-first coverage could conceal a missing startup wake. | upheld | Restore the transcript after restarting the hub, require the saved job to deliver before any replay, then replay solely to verify deduplication. |

### Round 7 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `b961e0e39e68f368984d29d4800eab4c8bfff3a6`. **Outcome:** unclean.

**Changed since Round 6:** Original-turn or bounded source matching for ordinary reports, and restart recovery before replay in the Pi test.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A later completion with inline text can take the result slot before an earlier eligible lookup settles. | upheld | `viewer/app/sessions.js:1089,1127` uses a finished guard that would then exclude the original report. Moved to the approved child. Carry the requirement to reserve selection before acknowledgment, and test a later completion event as well as later transcript text. |
| Mechanics | major | Original transcript offsets do not identify the same bytes in the served machine copy. | upheld | `machine/service.js:4248` deduplicates redacted rows when writing the kept transcript and `:4338` serves that copy. Moved to the approved child. Resolve the original source boundary on the machine and verify it with the actual hook and copier. |

### Round 8 — 2026-12-12

**Lanes:** intent (GPT / gpt-6.2-sol), mechanics (GPT / gpt-6.2-sol). Cross-family: no.

**Input:** `c4e7381621993ee332dc5f55290c56bf529e13ce`. **Outcome:** clean.

**Changed since Round 7:** The approved split moves background transcript-backed report lookup to a child. Existing bounded transcript reads and report settlement remain. Review the narrower event acknowledgment scope and the isolation check for an unrelated thread while a report read is pending.

Both reviews returned no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Event spool per-thread pause | partial | #362, `machine/service.js:4424–4490`. Existing focused test passed on 90c8beafb. | high |
| Remove routine hub-wide thread scans | pre-existing | #363, `viewer/app/threads.js:161` and `viewer/app/project-lead.js:399`. Verify the current hot paths during the incident trace. | high |
| Event receipt independent of waiting-launch wake | partial | 2446361b5, focused step-event fixture and re-run of five viewer files. Attribution, delivery and roster isolation remain. | high |
| Background relay wall-clock bound | partial | 893fa5a57, streamed partial-response test and re-run of four focused machine files. Fair scheduling and order remain. | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Isolate ordered machine spools and immediate cards (tricky) | Machine spool scheduler, card sequencing and service fixtures | Standard / gpt-6.1-terra high retry | wc-9d4d035212ac-worker-7 | Machine service, lead-input and comparison relay fixtures | done |
| T2 | Apply keyed roster evidence and recover dropped readiness (tricky) | Hub roster timer and exact ready transition plus focused fixtures | Standard / gpt-6.1-terra xhigh retry | wc-9d4d035212ac-worker-9 | Durable admission, durable lead delivery, comparison verifier delivery, fallback and report retry | done |
| T3 | Show status and retry in the queue (tricky) | Thread queue UI, browser fixtures and guide | Standard / gpt-6.1-terra | wc-9d4d035212ac-worker-3 | Thread and chat stability browser fixtures | done |
| T4 | Bound and diagnose the machine launch relay and start (tricky) | Machine launch forwarding, start and focused machine fixtures | Standard / gpt-6.1-terra | wc-9d4d035212ac-worker-14 | Comparison launch and machine service | done |
| T5 | Prove integrated two-thread recovery and replay (tricky) | Comparison publication integration fixture and test helper as needed | Heavy / gpt-6.2-sol | wc-9d4d035212ac-worker-12 | Isolated machine and hub, including Check Once Built row 1 | done |
| T6 | Derive delivery status and handle eligible retries (tricky) | Delivery status and retry proof module, with hub wiring after quota task | Standard / claude-sonnet-5-5 high retry | wc-9d4d035212ac-worker-19 | Polling index and durable lead delivery | done |
| T7 | Preserve staged prompt-clear receipts and isolate journal report relay (tricky) | Machine spool and journal comparison retry, hub prompt receipt and relevant fixtures | Standard / claude-sonnet-5-5 high retry | wc-9d4d035212ac-worker-17 | Machine service, comparison runtime and worker-results, hub prompt and verifier checks | done |
| T8 | Persist quota attribution and fence matching launches (tricky) | Hub event and launch quota paths, usage modules and quota fixtures | Standard / claude-sonnet-5-5 | wc-9d4d035212ac-worker-18 | Durable delivery admission and picker-selected quota suites | done |
| T9 | Carry one caller-visible budget across launch retries (tricky) | Agent CLI launch request and CLI fixture | Standard / gpt-6.1-terra | wc-9d4d035212ac-worker-8 | Viewer CLI fixture | done |
| T10 | Release the thread lock during ordinary input I/O (tricky) | Hub ordinary submit reservation and fresh settlement, transcript isolation fixtures | Standard / claude-sonnet-5-5 high retry | wc-9d4d035212ac-worker-20 | Durable admission, durable lead delivery and report retry | done |
| T11 | Bind hub launch admission and diagnose historical retries (tricky) | Hub launch admission, launch integration and Mockups owner procedure | Sub-lead / gpt-6.2-sol | wc-9d4d035212ac-sub-lead | Real machine and hub delays, lost reply, exact replay | done |

## Log

- 2026-12-12 — T6 module accepted as partial (band: self, bc4e577a2). Independent focused run passed 66 tests. Added exact readiness observation and dynamic chat projection/cache invalidation, plus coalesced retry handler tested against ordinary receipt and attachment settlement. Twenty-three polling and status checks passed. Remaining work is wiring the handler and keyed evidence into the application once T10 releases the shared files.
- 2026-12-12 — Choice: T6, delivery status: retain exact completion proof and HMAC key in hub memory. Bind tokens to the exact lead, launch, pane, head and evidence. Match the existing ten-second ordinary submit deadline, and keep buffered or blocked entries in their existing UI state.

- 2026-12-12 — T8 accepted (band: self): focused worker rerun passed 106 checks. Integrated recheck passed 166 including a pending observation admitted after placement blocking the exact machine start, while a different pool launched. Preserved pending entries without age-based eviction, kept them private, bounded wakes as well as ticks, and probed only the source machine. Missing source generation backs off.
- 2026-12-12 — Choice: T8, quota attribution: third-party evidence with exact generation is deferred, while inline handling remains for the physical pool and model conflict. Shared eligibility consults saved pending state; definitive generation change releases it, unreachable status retries.
- 2026-12-12 — T10 report-read portion covered directly: eight report retry checks passed, including independent durable intake while another transcript read is held and text-carrying completion avoids lookup.

- 2026-12-12 — T7 accepted (band: self): 266 machine and 53 viewer checks passed on independent worker-tip reruns. Real machine journal proved B bound while A was held, exact ID retry after restart, once-only receipt binding and order. Added complementary hub stale-pane fixture, 46 viewer delivery tests passed.
- 2026-12-12 — Choice: T7, machine scheduler: order legacy equal timestamps with journal first, use a shared monotonic stamp for new cards and results, and rotate freed slots by thread name.
- 2026-12-12 — Choice: T7, viewer prompt guard: mark a previously staged older-pane delivery superseded when its matching identity arrives on a newer pane without lifting the current hold.

- 2026-12-12 — T11 integrated by the sub-lead during the worker quota wait. Isolated hub and machine delay, concurrent admission, expired waiter, lost reply, stopped-worker/worktree replay and changed-brief refusal passed. The broader launch and restart check passed 70 cases. Added the results to the Mockups owner procedure.
- 2026-12-12 — Choice: T11, launch admission: save the request digest and caller instance on the session record, keep the original dispatch while unanswered, and time authorized launch waits and machine work. Refuse legacy reuse when saved records lack proof of the request.
- 2026-12-12 — T6 ran after its quota wait and returned no implementation (ef4cdb721). Keep it pending for a scoped retry. T7 resumed through the alternate Claude lane.

- 2026-12-12 — T4 accepted (band: self), 247 independent machine checks at 45a9abb5c. Integration retained the five-second per-try relay cap clipped to the single budget, and returns from closed responses. Hub binding, historical comparison and injected hop checks remain T11.
- 2026-12-12 — Choice: T4, machine/service.js: log calls of one second or more, cap problem detail at eight per relay, and check optional caller/caller instance on existing machine start proof. Bound partial agent request bodies carrying launch deadline.
- 2026-12-12 — T6 admitted into quota wait until 11:00 UTC. No builder process was launched at this check. Use the configured worker ladder with GPT excluded for the separate machine-only T7 retry while T6 waits.

- 2026-12-12 — T11 partial accepted for refusing ambiguous ended legacy attempt reuse (band: self, 5319a5e62). Independent launch integration rerun passed four tests. Durable exact replay and isolated timing remain. Escalated the outstanding work to Standard high.

- 2026-12-12 — Bound staged prompt receipt and integrated publication passed 53 viewer checks, including both real two-thread fixtures. The chat working indicator now follows the queue’s projected activity when present. Four focused Firefox and Chromium checks passed.

- 2026-12-12 — T10 first result e00297a74 contained passing unchanged fixtures and no implementation. Kept the task pending for a narrower Standard high retry.
- 2026-12-12 — Integrated the staged legacy clear response with its exact original prompt and delivery IDs and extended the existing prompt fixture. Journal replay and bounded ordering checks remain T7.

- 2026-12-12 — T5 accepted (band: self). Worker and independent runs passed all five real-service fixtures. Independent run overlaid exact 362855edd fixtures on e60a1b92e. Check Once Built row 1 held A's real lock from the first queue timer, made B eligible later, and observed B's first paste after 99 subsequent ticks while A remained held. B started with no initial prompt, had one dropped ready with no replay and settled the queue. Separate case forced 503 for A, observed B first, dropped A's committed reply, replayed the exact ID once and checked order, attachment bytes and queue settlement. Pre-roster negative control failed at B recovery.
- 2026-12-12 — Choice: T5, isolated fixtures: gate readiness at the real B session name, compare pane text through the existing follow-through parser, verify exact ready-delivery spool settlement, and exercise the legacy submit route because the scripted pane cannot prove an enrolled epoch.
- 2026-12-12 — Choice: T5, lock probe and run: bound the lock at 30 seconds, distinguish timer callback context, and supply scratch-only detached Git metadata for the isolated service revision checks.
- 2026-12-12 — T7 partial reviewed (band: self, d7df75d68). Independent re-runs passed 260 machine and 51 viewer tests. Real hub staging lacks the echoed receipt identity, and durable journal replay, cross-kind order and bounds still require checks. Re-brief after the machine launch task releases its file.
- 2026-12-12 — Choice: T7, staged receipt: require an exact matching delivery ID for staging, retain compatibility for terminal receipts without it, and match the available pane generation.
- 2026-12-12 — Choice: T7, journal work: share the card in-flight lane, stop on a pending or refused same-thread head, and use a stub journal only for initial isolation evidence.

- 2026-12-12 — T2 accepted (band: self): 81 owned focus checks passed at bba388fc1. Two adjacent fixtures assumed the previous timing. Moved the stale roster test’s hold to the roster response and checked the confirming read. The restart test now waits for the saved post-event delivery. Both files passed together, 65 tests. T5 still needs integrated real-service evidence.
- 2026-12-12 — Choice: T2, roster work: 32 rotating thread and machine slots, a 10-second positive proof age, shared machine roster requests and per-thread confirming reads for missing sessions.
- 2026-12-12 — Choice: T2, roster recovery: let active launches become ready while a private exact turn fence prevents premature delivery. Preserve the normal ready path and keep an ended initialized launch waiting when completion proof is unavailable.
- 2026-12-12 — Choice: T2, focused fixtures: hold a missing-session confirmation on A while making B eligible and use a saved submission identity for the completion fixture.

- 2026-12-12 — T5 third attempt da062909f reached A’s actual thread lock and repeated the passing replay case. B was already ready from the start response even though the subsequent ready event was dropped. Re-briefed a machine-ready gate before launch, and escalated T5 to Heavy. Neither probe is credited as integrated coverage.

- 2026-12-12 — T1 accepted (band: self), 258 independent passing checks at b37f6072f for machine spool scheduling and direct card order. Staged clear and comparison-journal isolation remain T7.
- 2026-12-12 — Choice: T1, machine spool: two independent background heads per kind, 32 starts per pass, rotating selection with rescans, and one isolated fallback lane for unresolved owners. Idle overlapping drains wait for earlier passes then rescan.
- 2026-12-12 — Choice: T1, machine spool identity: monotonic process-local card timestamps and durable generated IDs for legacy files before relay.
- 2026-12-12 — Choice: T1, machine service fixtures: partial and held HTTP responses, with existing lost-response replay coverage.

- 2026-12-12 — T3 accepted (band: self): 330 Chromium and Firefox checks passed on independent rerun at 74df5bb69. Fixed pasted report whitespace. T6 owns the service projection and will align the separate chat working indicator with proved delayed delivery.
- 2026-12-12 — Choice: T3, viewer/pages/thread.js: used lead starting, lead working and delivery delayed strings with legacy fallback.
- 2026-12-12 — Choice: T3, viewer/pages/thread.js: enable retry only for a recognized projected state carrying an opaque token, disable throughout request and refresh.

- 2026-12-12 — T9 accepted (band: self): 11 CLI tests passed on rerun. Trimmed trailing whitespace in pasted worker evidence. Machine and hub use of the same deadline remains T4.
- 2026-12-12 — Choice: T9, CLI deadline fixture: shorten the constant only in the compiled test module and combine a 503 retry with a stalled partial reply.
- 2026-12-12 — Choice: T9, viewer/app/wc.js: report expired start as the existing hub unavailable error.

- 2026-12-12 — T5 retry produced a partial fixture at 203fbabeb. The ordinary-ready failure and replay case passed a baseline probe. Row 1 failed before A entered its assumed endpoint and has no valid negative control. Kept the fixture off the build branch, preserved the attempt and changed the next brief to use a real A hub lock observed from the first timer tick. Escalated T5 to Standard xhigh.

- 2026-12-12 — T2 retry partial accepted for public event delivery wake and per-thread queue retry slots (band: self, 6b67972e5 and 70223f0fc). Five focused viewer files passed 77 tests on independent rerun. Narrowed T2 to roster recovery and assigned lock-safe ordinary submits and transcript isolation to T10. Escalated T2 to Standard xhigh.
- 2026-12-12 — Choice: T2, event intake: defer public delivery and preserve receipt-dependent internal callers.
- 2026-12-12 — Choice: T2, queue retry: 32 rotating slots skip locked threads. Focused fixture holds a snapshot read and report fixture polls the deferred wake.

- 2026-12-12 — T1 partial accepted for the background wall-clock limit only (band: self, 893fa5a57). Reran the four focused machine files, 256 passed. Kept T1 focused on spool and immediate-card scheduling. Assigned staged prompt receipts and journal report isolation to T7. Escalated T1 to Standard high.
- 2026-12-12 — Choice: T1, machine/service.js: opt-in absolute timeout for background spool and comparison relay calls preserves direct-call timeout behavior.

- 2026-12-12 — T5 first report 7a405c28f contained only a passing baseline run. No integration test landed. Re-briefed exact machine/hub fixture and interception seams and escalated to Standard high.

- 2026-12-12 — T2 partial accepted for the waiting-launch wake only (band: self, 2446361b5). Reran the five focused viewer files, 75 passed. The first worker reported its remaining work incomplete. Narrowed T2 to the delivery/roster boundary and assigned durable quota attribution to T8. Escalated T2 to Standard high.
- 2026-12-12 — Choice: T2, viewer/app/hub.js: scheduled the existing waiting-launch retry with setImmediate and kept periodic recovery.

- 2026-12-12 — Decomposed approved scope from f7b44589a. T5 owns Check Once Built row 1 and the full two-thread replay check. The prior baseline machine test exercised only a simulated ready relay.

- 2026-12-12 — T6 accepted (band: self). The sub-lead wired the authenticated retry, shared roster check and bounded completion observation after T10 admission was available. The production route submitted one exact attachment for two clicks and returned current state for stale and resolved tokens.
- 2026-12-12 — T10 integrated by the sub-lead (band: self, initial worker commits `0afcad181`, `de4c95945`). The ordinary enrolled, managed and legacy submits now complete their transport outside the thread boundary. Added and checked exact head settlement, same-thread event receipts, preserved queue appends, lost reply and stale pane rejection. Kept a required bounded report read and report settlement intact. Compatibility receipt reconcile waits for an in-flight managed submit to provide its generation; four real Codex recovery cases passed on the repaired tree.
- 2026-12-12 — Choice: T10, queue wake: keep the plain thread lock for a normal wake and let package succession use its existing coordinated boundary. A caller joining an active wake can finish its own acknowledgment immediately.
- 2026-12-12 — Choice: T10, in-flight receipt: keep one ordinary dispatch per thread and give its normal response custody of the saved reservation until it settles. The periodic pass reclaims work after an ambiguous response.

### Mockups incident update, 2026-12-12 UTC

The Mockups lead confirmed that its `viewer/pages/thread.js` changes are in the popup layout, viewport and Files focus. This plan uses the queued-message status area. Neither saved remediation attempt appeared in the latest successful roster read. The last measured launch failure is still T2 at 07:12:55–07:14:28. The failing launch hop remains unknown.

The Mockups team found the original verifier's resend inputs at 07:09:16 and 07:16:02 and the corresponding FAIL outputs at 07:10:06 and 07:16:47. Neither reached comparison intake. The machine registry was checked here and the verifier row lacks both `codex_thread_id` and `source_transcript`. The user data and captures remain with the owning thread.

`connectors/codex/machine.js:14` returns no transcript without the Codex thread ID. `viewer/app/sessions.js:1088` reaches comparison selection only after extracting a report from the stop payload or transcript. `machine/lib/comparison-runtime.js:127` separately accepts an already extracted report with an exact selected identity. These are distinct checkpoints to trace. The missing identity can explain a failed transcript lookup. Whether it caused the missing report, and why the identity went missing, are still open. There is no evidence linking it to the launch timeout. The approved follow-up covers missing source association independently of delayed intake. Do not attach a transcript based on checkout alone or edit the live registry to recover the build.

### Verifier report follow-up handoff

Round 4 split approved on `f5e1373c-8eec-4721-a8b8-223c5e422cdd`. Handoff complete. Stub card `b9612999-8dd9-4e49-8126-85b36d376504`, child thread `bec032e67c26`.

The verifier report requirements at the split are preserved in the Spec of `d85efae2a` and the Review Rounds 2–4 tables above. The child carries the unreadable bound rollout check and the authorized replacement test.

```json
{
  "title": "Recover missing verifier reports",
  "summary": "Recover a verifier report when its completion arrived before the transcript could be read, as in the Mockups build on wc/4d7c0ee02ff3. Start with docs/plans/delivery-resilience/PLAN.md, especially its Mockups incident note, verifier report requirements and Review Rounds 2–4. Preserve deferred legacy Codex completions across restart, match recovered text to the original verifier and turn, and deliver it once. When that match cannot be made, show the unresolved report and verify an authorized replacement path that preserves evidence. Document how the Mockups build owners can recover it. This uses the parent’s durable event intake.",
  "depends_on_parent": true,
  "commits": [],
  "group": "Agents & workflow"
}
```

### Ordinary report follow-up handoff

Round 7 split approved on `4b4fa5d3-1edc-4a91-a387-c2e13ca3f410`. Ordinary report handoff complete. Stub card `9650a7b5-695c-4feb-b0db-ff993f4075dd`, child thread `bf57f249f56e`.

The ordinary report requirements at the split are preserved in the Spec of `b961e0e39` and the Review Rounds 5–7 tables above.

```json
{
  "title": "Move transcript-backed report reads out of event intake",
  "summary": "Make ordinary reviewer, researcher and verifier transcript lookup run after durable completion acknowledgment when the transcript source is available. Read docs/plans/delivery-resilience/PLAN.md, especially the original ordinary report requirements and Review Rounds 5–7. Save exact restartable lookup work before acknowledgment, reserve the first eligible completion until settlement or expiry, and resolve the original turn on the machine without treating source offsets as offsets in its redacted, deduplicated copy. Verify one delivery across restart without event replay, then verify deduplication. Test a later completion and transcript answer while the original lookup is still pending using the real hook and machine copier. Coordinate shared interfaces with the Recover missing verifier reports follow-up. This uses the parent’s durable event intake.",
  "depends_on_parent": true,
  "commits": [],
  "group": "Agents & workflow"
}
```

### Ready check, 2026-12-12

The hub answered the session check. Its machine service reported the serving checkout's commit `90c8beafb`. The thread's Codex login check passed, Claude is available and signed in, and Codex preflight reported a fresh token. The session roster contained no planning assignment.
