---
slug: codex-missed-turn-end
status: ready-for-review
created: 2026-12-06
---

# Recover missed Codex turn endings

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

Empty.

## Watch List

Empty.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode and cover the two stuck reports, late notifications, and service restarts. | Confirmed scope. | user |
| 2 | Recover app-accepted turns in an already-bound Codex thread lead. Require a fresh input boundary and positive evidence of completion. | The hearth stall began in a bound session. Arbitrary transcript history cannot identify a current turn safely. | defaulted |
| 3 | Overlap with bb4dfa1a4674: that thread owns follow-through once a turn ends. This plan restores the turn-end signal. | Collin split those two changes in the earlier plan and confirmed missed-turn recovery here. Neither feature requires the other to ship. | user |
| 4 | Preserve waiting queue entries through restarts and give submissions caused by a recovered turn durable replay protection. Keep broader lead handoff and submission-policy changes outside this plan. | A repeated completion or lost receipt must not send either saved report twice. | defaulted |
| 5 | Require explicit recovery support at dispatch and on the recovery event endpoint. | Either service can be upgraded first. The existing submission ID is also sent by older hubs. | review-round-1 |
| 6 | Keep a turn's identity through a no-op or input that joins it. Fence genuine and inferred completions of a superseded turn. | An empty Enter can leave an old turn alone. A delayed real hook can otherwise clear a newer turn. | review-round-1 |
| 7 | Resolve a submission receipt on its original session before retrying or moving it. Save the usage result with the completion. | Restarts and lost responses must preserve delivery and holds. | review-round-1 |
| 8 | Use dedicated versioned routes for enrolled input and its completion, and durably register a browser operation before it can type. | A lost response must leave enough evidence at both services to prevent an old end from releasing the queue. | review-round-2 |
| 9 | Keep a thread-wide delivery barrier during unresolved replacement receipts, and distinguish a buffered draft from an unsent message. | Queue order and Take back depend on what actually reached the composer. | review-round-2 |
| 10 | Fence operations before declaring them unsent. Hold new deliveries during unresolved browser input. Preserve accepted hooks and the original rendered submission until their outcomes settle. | Timeouts cannot cancel work already in transit, and a style change must not alter what a receipt means. | review-round-3 |

## Spec

### Eligibility and evidence

- Scope recovery to Codex leads in regular project threads (`role === 'lead'` and both `project_lead` and `assistant` false or absent) with a live ready pane and a rollout bound by existing hook handling. Enroll normal app-managed submissions from idle, including internal results, through a dedicated, versioned and hub-authenticated machine input endpoint. Its path must fall outside legacy submit/keys matching, so old machines reject it before any paste or keypress. The recovery event likewise uses a versioned machine-authenticated hub endpoint that older hubs reject before any turn or usage effects. Keep the event queued until the opted-in hub can acknowledge it. Legacy dispatch remains available where support is positively absent and no enrolled operation was attempted with an unknown result. Never fall back to a legacy mutating request after a timeout, ambiguous error or lost response from an enrolled operation. The startup turn, pre-upgrade in-flight turns and unbound rollouts have no eligible boundary. Use the existing replacement-lead path for a session already stuck before deployment.
- Before Enter for an enrolled input, persist the submission ID, an opaque input generation, the managed session and provider thread, and the same bound rollout's file identity and complete-record byte boundary. Arm recovery only after machine submission is durably accepted. Serialize dispatch, browser input, compaction, account/runtime changes, hook preparation and reconciliation per machine session, and serialize dispatch and turn updates per hub thread. Dispatch and evaluation may be asynchronous. State changes must still be fenced to the expected generation.
- Keep the current generation on empty browser Enter, a definitely failed input, or a Send now that joins the same Codex turn. A confirmed newer provider turn supersedes the previous generation. Browser Enter/C-m and Send now must distinguish these outcomes from unknown acceptance using the same session and provider evidence. While a potentially superseding input is unresolved, do not apply a completion until current ownership is known. Compaction, switching and an untracked turn that changes ownership end eligibility for the affected generation. Retain superseded known turn IDs so a genuine end for one cannot mark the newer turn idle. For potentially superseding browser Enter/C-m on an enrolled session, persist an operation ID against the current generation at the hub before calling the versioned machine input endpoint. The machine persists that key operation's disposition before acknowledging and exposes it to read-only receipt reconciliation. Delay application of both genuine and inferred completions for the prior generation while the key operation is unresolved. After a lost response or restart, resolve the same operation ID as a no-op, same-turn input, confirmed newer turn, definitely unsent or still unresolved before applying a waiting completion. Receipt lookup never presses Enter. While this reservation is unresolved, block both ordinary queue sends and Send now, including when the hub previously considered the lead idle. Keep receipt checks running. Use the confirmed disposition rather than treating a successfully posted keystroke as a new busy turn.
- Read only bounded complete records after the saved boundary in the same bound rollout. Match the enrolled input to its main-thread start and successful completion using the Codex turn ID. Require a ready pane with an empty composer across the existing idle grace. Before preparing completion, recheck the pane, file, generation and any newer starts. A later independently enrolled current turn can recover from its own matched completion. A newer untracked or ambiguous start, incomplete evidence, interruption or file replacement never proves the enrolled input ended as the current turn. Keep the genuine-hook path for completions of the current turn. Honor permission, usage, compaction and existing delivery holds.
- Keep provider interpretation in the connector. Keep Codex turn IDs out of the hub's numeric ordering fields. Preserve Antigravity and other providers' existing paths. Store bounded private correlation metadata. Diagnostics contain identities, timestamps and outcomes without prompts, transcript text or tool output. The source of the missing notification remains open.

### Complete the turn once

- Elect a single completion under the machine session's serialization, including raw offline hook replay. Check genuine and inferred completions against known current, superseded and already completed provider turn IDs before allocating a sequence or changing usage, permissions, reports or turn state. An unprepared proposal does not suppress the genuine hook. A genuine hook that wins uses normal turn-end processing. A prepared winner survives restart and is promoted to the existing spool under the same event identity. Persist the winner, sequence, full prepared event including any applicable usage/limit reading, and its usage cursor update together before publishing or clearing activity. Use only the reading for that completion, with no consumption of a newer turn's reading. Replay preserves the reading even when the cursor has already advanced.
- Apply an enrolled completion at the hub against its accepted current input generation. If input ownership cannot yet be established on the machine, retain a genuine hook durably with its original identity as pending evidence, including in raw offline replay. Startup and queue retry must revisit that record. Temporary uncertainty is neither ignored nor rejected. If ownership is known on the machine but the hub still has a pending input, save the full event in the hub's durable pending state under the thread lock before acknowledging it. Only discard a machine spool record after durable handoff or definitive rejection. Reconcile the saved completion when the corresponding input receipt settles, rechecking its turn ownership then. Save the ended state before trying delivery. Ignore obsolete or duplicate completions before any changes to usage, activity or queue state. Retain completed/superseded identity evidence for the life of the relevant session and restore it after restart. Keep event relay off the machine session lock so the hub can submit the next input.

### Deliver each waiting report once

- Save the stable submission ID and original recipient before every enrolled dispatch, including the input that starts the missed-hook turn and each report released by recovery. A read-only receipt reconciliation path must run independently of the delivery gate and permission or usage holds. It can ask whether the original machine accepted the input without sending any keys. The machine persists the accepted generation and disposition before acknowledging, retains enough receipt state to resolve the original ID across restart or lead replacement, and returns the same accepted receipt on replay. Persist reservation and the transition to possible dispatch so a never-received request or definitely unsent input can retry automatically with the same ID when new sends are allowed. A missing acknowledgement alone is not grounds for reporting an ambiguous dispatch. A read-only lookup with no matching record cannot prove an in-flight request unsent. Before Take back, reassignment or release of a key reservation on a no-send outcome, use an authenticated finalize operation serialized with dispatch on the original machine. It either returns the existing possibly typed or accepted disposition, or persists a terminal no-send fence for that operation ID before returning. A delayed request must check the fence before typing. An ordinary delivery retry can reuse the same unfenced ID without finalizing it. Record a successful paste followed by a definitely failed Enter as a buffered draft, distinct from never pasted. Retry only Enter for that same operation and recipient if the exact draft is still confirmed intact in the composer. If the draft has been cleared or changed, establish its disposition before retrying. Never paste over pending or unknown content. Pin each enrolled operation to the original rendered payload and writing-style version. Compare a buffered draft to that payload, reuse it on retry, reject different content under the same ID, and settle history and style from the payload actually accepted. Keep the pinned payload in existing private submission state and out of diagnostics.
- On an accepted receipt, settle sent history and queue removal together. Preserve a completion already applied or deferred for that input rather than restoring a busy marker over it. If there is positive evidence that an interrupted dispatch could have typed the report but acceptance cannot be proved, keep the entry and show a delivery error without automatically pasting it again. A lead replacement keeps an unresolved dispatch tied to its original recipient and places a durable thread-wide delivery barrier before all later queued entries. Receipt checks continue independently of that barrier. If accepted, settle the old entry and resume the replacement queue. If definitely unsent, move the entry ahead of its original successors and resume in order. If the receipt is unavailable or ambiguous, retain the barrier and the delivery error without sending a later report or a second copy of the first. Keep the existing restart context ordering once delivery resumes. For otherwise eligible user messages, Take back remains available when the machine never received the input or confirms it was never typed or left buffered. Gate this in the API and UI on the dispatch disposition, with existing legacy behavior, rather than presence of a stable ID. Broader lead handoff and general submission-policy changes are outside scope.

### Validation

- `node --test machine/test/codex-missed-turn-end.test.js machine/test/agy-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. Add the Codex machine tests with fake tmux and temporary rollout files. Exercise successful recovery, open and newer turns, partial and replaced rollout data, missing baseline, empty and superseding browser input, failed and same-turn Send now, late genuine hooks even when inference never won, and restart with a prepared completion and reached-limit reading. Cover a successful paste followed by failed Enter, and verify the retry sends only Enter for the confirmed buffered draft. Test both mixed-version directions and lost responses with an old machine. Assert the rejected paths cannot release or change a newer turn. Run `node connectors/export.js --check` if a manifest changes.
- `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js`. Add a regression using the real machine and hub fixture pattern. Save two reviewer results while a bound lead is still active. Write the matching completion without sending the live hook. Allow recovery and assert the first result is submitted once. Replay the old hook while the first report's turn is active and verify the second remains queued. End that turn and verify the second result and sent history each appear once. Restart the hub and machine around event application and a lost submit acknowledgement. Cover the triggering input's lost acknowledgement, requests that never arrive, a genuinely ambiguous dispatch followed by replacement, a completion before acknowledgement, and receipt reconciliation during a hold. Assert the restored limit can still hold both reports. Lose a browser key response after it starts a newer turn and prove an old completion cannot release the next report. After replacement with the original receipt temporarily unavailable, verify the later report stays queued and a confirmed-unsent receipt restores the original order. Exercise API Take back for a confirmed-unsent reservation and an unresolved one. Race a not-yet-started machine POST with the no-send fence and verify the late POST cannot type. While a browser Enter receipt is unresolved, validate that normal and Send now delivery wait even when the hub had previously seen the lead idle. Test both restart points for a deferred genuine hook, then resolve a no-op or an unsent receipt and apply the completion once. Change the writing style between paste and Enter retry and assert the accepted payload and version still match.
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js test/app-send-now.spec.js`. Cover Take back and the existing status label for confirmed-unsent and unresolved user messages. Preserve Send now behavior.
- Update the connector contract and its router if the optional interface changes. Document the behavior and its rollout boundary in the machine and viewer APIs, the Threads guide, and the guide index. Refresh any guide source references shifted by the changed code.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

| Crash exactly after an input could have been typed and before its acceptance can be established from durable or transcript evidence | Retain the queue entry and surface the unresolved delivery. Automatic resubmission in this narrow window could paste a report twice. Ordinary lost responses and restarts with an available receipt still converge. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round, whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A late genuine end can clear a newer turn when inference never won. | upheld | Fence superseded provider turn IDs on both event paths, before effects. |
| Mechanics | major | Empty Enter, failed input and same-turn Send now can invalidate the only current completion. | upheld | Preserve ownership until supersession is confirmed. |
| Mechanics | major | A lost acknowledgement for the triggering input can block completion or repeat the input. | upheld | Use durable receipts for every enrolled input and reconcile independently of holds. |
| Mechanics | major | Cursor advancement before durable event preparation can discard a reached-limit reading. | upheld | Persist usage reading and cursor with the prepared event. |
| Mechanics | major | Lead replacement can transfer an ambiguous dispatch as a fresh send. | upheld | Resolve against the original recipient before movement. |
| Mechanics | major | A mixed-version deployment can let old hub code apply an inferred end. | upheld | Require explicit opt-in and a versioned event endpoint. |
| Mechanics | minor | Shared code changes can shift guide references outside the Threads guide. | upheld | Refresh affected guide source references. |
| Intent | major | A missing acknowledgement is conflated with an indeterminate paste. | upheld | Retry definitely unsent IDs automatically. Use the delivery error only for a possible paste with no conclusive evidence. |
| Intent | minor | Machine-only polling could remove cross-service generation and receipt rules. | declined | The existing sequence fence only protects Send now and the legacy hub can process an old real completion as current. Queue dispatch and event acceptance also occur in separate services and can be replayed out of order. See `viewer/app/routes.js:1293-1299`, `viewer/app/sessions.js:697-717,857,928-939`, and `machine/service.js:2200-2222`. |
| Intent | minor | A newer matched turn should recover without relying on the old boundary. | upheld | Recover a newer enrolled turn on its own evidence. A merely newer completed transcript record cannot establish input ownership. |

### Round 2 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** Explicit mixed-version opt-in and event routing. Separate a no-op or same-turn input from confirmed supersession, fence real and inferred ends, and persist the usage reading with completion. Resolve durable input receipts independently of delivery holds, including interrupted delivery across lead replacement.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The eligibility wording can be mistaken for the separate Project Lead feature. | downgraded | Minor wording ambiguity. IDEA and Decision 2 identify the ordinary thread lead, and `viewer/app/sessions.js:1002` excludes Project Leads from the reviewer-start path. The Spec now names the explicit role and flags. |
| Mechanics | major | Old machines can type before acknowledging recovery support. | upheld | Use a dedicated versioned input path outside legacy matching and avoid fallback on an unknown outcome. |
| Mechanics | major | A lost browser Enter response can leave the old generation current at the hub. | upheld | Reserve the operation before dispatch and gate both completion paths until its receipt is resolved. |
| Mechanics | major | A replacement can deliver a later report while the first one's receipt is unavailable. | upheld | Use a durable thread-wide barrier and restore original order after reconciliation. |
| Mechanics | minor | A successful paste followed by failed Enter can cause a duplicate paste. | upheld | Treat it as a buffered draft and retry only Enter when the matching draft is still present. |
| Mechanics | minor | A stable ID can hide Take back for a message that definitively never reached the lead. | upheld | Gate Take back on delivery disposition and cover its API and browser paths. |

### Round 3 — 2026-12-06
**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:** Explicit regular-thread eligibility, versioned input paths, a durable browser input reservation, a replacement delivery barrier, and receipt-aware buffered draft and Take back behavior.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Missing receipt can race a delayed request that later types. | upheld | Require a terminal no-send fence before withdrawal, reassignment or clearing a key reservation. |
| Mechanics | major | Queue sends can proceed while browser Enter's outcome is unresolved. | upheld | Gate ordinary delivery and Send now, with receipt reconciliation still running. |
| Mechanics | major | A real hook can be discarded while input ownership is unresolved. | upheld | Persist deferred hooks under the original identity and acknowledge only after durable handoff. |
| Mechanics | major | A style change can strand a confirmed buffered draft or record the wrong accepted payload. | upheld | Pin dispatch payload and style version until its receipt settles. |

## Prior Work

PR #328 added turn-end timing. The existing Antigravity fallback is an example of the polling seam. Neither implements Codex recovery.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-06. Paused for a scope choice on durable input and receipt recovery after repeated findings in that area.
- 2026-12-06. On hearth the last matching bridge, machine receipt and hub application for the affected lead were at 08:03:46 UTC. Four later Codex completions had no matching turn-end trace through 08:47 UTC. Two reports saved at 08:08 and 08:10 were still queued around 08:46. Evidence establishes a stale busy state. It leaves the notification's point of failure open.
