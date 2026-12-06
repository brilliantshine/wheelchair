---
slug: codex-missed-turn-end
status: verifying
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
| 11 | Ship recovery of acknowledged ordinary Codex turns here. Move interrupted input, delivery receipts and replacement ordering to Recover lead message delivery after a restart. | Collin chose Split it off. The hearth regression can be exercised without changing delivery policy when an input response is missing. | idea-change |
| 12 | Fetch recovery evidence on demand from the machine, and check it again before the next send. | A disconnected callback can become stale or block ordinary notifications. The hub already knows when it has a waiting report and which turn it acknowledged. | review-round-4 |
| 13 | Preserve the existing same-ID acknowledgment and account-switch readiness. Keep durable writes ordered and network delivery outside session serialization. | Recovery should compose with normal retries and usage holds without introducing a queue stall. | review-round-5 |
| 14 | Keep an already observed end when its send acknowledgment arrives later, retry a temporary guard obstruction, and resume a saved account switch. | Ordinary event and response order can vary. Existing holds must be able to clear. | review-round-6 |
| 15 | Correlate provider input with the actual app submission. Resolve restarted account switches from durable machine state and commit the destination before Carry on. | A timestamp boundary alone cannot distinguish a dropped app input from a later terminal turn, and a successful resume must use the right account. | review-round-7 |
| 16 | Remove new account-switch orchestration from the Codex recovery path. Apply the existing limit hold and expiry behavior when inference discovers a limit. | The broader restart and acknowledgment issues belong to the existing interrupted-account-switch work. This supersedes the new switch machinery in Decisions 13–15. | review-round-8 |
| 17 | Advance bounded scans across poll attempts and reuse the original rendered text for an accepted retry. | Long turns and a style change must not strand a report or record text that was never sent. | review-round-8 |
| 18 | Preserve an eligible turn after a confirmed no-op key and settle recovered limit expiry before dispatch. | An empty Enter or timer order must not lose a valid recovery or reorder the next message. | review-round-9 |

## Spec

### Eligible turns

- Recover leads in regular Codex project threads with a ready live session and a rollout already bound by the existing hook. Enroll ordinary app submissions that the hub has acknowledged and durably saved as busy, including the submissions of saved results. The startup turn, turns started before deployment, unbound sessions, Send now, browser-terminal Enter, direct terminal inputs and other provider paths remain outside recovery. For an already stuck pre-upgrade session, let the old lead exit cleanly, then use Restart lead to move its waiting queue to a replacement.
- Use a dedicated, hub-authenticated submit action on the machine, outside legacy submit path matching. Use it for normal delivery to these leads, with the same queue and paste semantics as ordinary Submit. Before pressing Enter from a ready idle pane, record the bound rollout identity and the byte boundary after its last complete row. Tie it to a machine input generation, session identity and submit ID. Save a private keyed digest of the exact rendered text sent to Codex, with any normalization limited to known transport transformations. If the recovery baseline cannot be established, submit normally and acknowledge without a recovery generation. Otherwise return the generation only after sending the input and saving the enrollment, and save it at the hub when ordinary submit acknowledgment is applied. A machine that explicitly does not support the action can use the existing legacy path. A timed-out or otherwise ambiguous action cannot establish eligibility or trigger an immediate fallback send. General lost-receipt recovery remains in the follow-up.
- Suspend inference while a browser Enter or C-m might submit input. Serialize classification and key dispatch with machine recovery and use the hub thread lock while awaiting the result. When the connector can confirm an empty-composer no-op, retain the prior generation and busy state at both services. A key that may submit or supersede a turn, or whose outcome is unknown, disqualifies inference for that generation and leaves genuine-hook handling in place. Invalidate inference before Send now, compaction and account/runtime changes that can supersede the turn. This no-op check adds no durable key receipt or recovery for terminal-origin turns.
- The hub queue retry path can request recovery when there is a pending entry, the hub still marks the eligible acknowledgment busy, and neither side has an active hold. Make a bounded machine-side check under session serialization. The Codex connector scans complete main-rollout records after the input boundary, in the same bound file. Require a uniquely matched `task_started`, a main user-message item that matches the submitted text digest and carries that turn ID, and a successful `task_complete` for the same turn, with no subsequent distinct start. Prefer the Codex `item_completed` event for a `UserMessage` bearing its provider turn ID. If the installed version does not expose a positively correlated user message, the recovery request must decline rather than infer from the first start after the boundary. Also require and an idle ready pane with an empty composer through the existing idle grace. Recheck this evidence and generation when preparing a completion. Any newer start without a new acknowledged app generation, active turn, failed or interrupted turn, ambiguous or replaced file, or missing qualification leaves the queue to normal delivery. Never infer from transcript freshness, timestamps or earlier completed turns alone. Keep the last processed complete-row offset and bounded match state per input generation and file identity, including the matched start, user item and end. Continue the scan across poll requests until caught up. After a restart it may start again from the saved input boundary and make the same incremental progress. Do not apply completion before accounting for every complete record through the inspected file end. Reset or decline on discontinuity, a changed file, or ambiguous evidence. A line that does not fit one request's remaining budget can be read across requests up to a fixed maximum record size. If evidence exceeds that maximum, decline rather than skip it.

- Keep diagnostics to identifiers, times, state labels and bounded reason codes. Do not log pane contents, transcript rows, prompts or tool output on success, error or rejection.

### Complete the turn once

- Make the bounded check a versioned, hub-authenticated request to the machine. It returns a locally prepared completion to the caller and never waits for or triggers a hub callback. Inferred completions have no place on the ordinary event spool. Older services leave the versioned recovery path unused while genuine hooks continue through their existing routes.
- Under the machine session lock, arbitrate with genuine hook preparation and input, including raw offline hook replay. Limit the session lock to local preparation and persistence. A genuine hook with step flushing writes those events to the local spool without draining it under the session lock. Schedule ordinary relay after release, including its final hook event, so a hub request running under its thread lock never waits for a machine task that is itself waiting for the hub. If a genuine end already won, preserve its normal path. When inference wins, durably store one prepared result with its delivery ID, sequence, managed generation, provider turn ID, and any applicable usage/limit reading with the associated cursor update. Serialize shared machine registry publication across sessions, taking each snapshot and publishing it in writer order. Do not acknowledge preparation before the snapshot containing it is durable. One failed publication must leave later writes retryable. Only consider usage from the matched turn. Drop a later genuine hook for that recovered turn before it allocates a sequence or changes activity, usage or permission state. Keep the completion record across restart and replay the same ID and usage reading. Keep provider IDs separate from numeric sequence fields.
- On every request, including one repeating after a connection drop or either service restarting, revalidate prepared evidence against the current machine generation, bound file, ready pane and most recent provider start/end records before returning it. Never reuse an earlier recovery response on the hub without asking again. If a newer turn superseded the evidence, keep the old hook suppression record but do not return the old turn as current. Ordinary genuine ends for newer turns follow the existing path.
- While holding the hub thread lock, require the same current acknowledged eligible busy generation before applying the response through ordinary end handling. Save deduplication, the ended state and a guard for the first subsequent submission in the same durable change. Honor existing holds, including limits learned from the recovered end. Carry the guard when the queue can next submit, including after a hold or restart. Use the existing limit-expiry behavior and Continue entry under the hub thread lock. A recovered limit still gates all dispatch until its expiry is durably settled and any Continue entry is queued ahead of saved reports. Share the same settlement between delivery and the expiry sweep, so the queue retry between timers cannot overtake Continue or insert it twice. If the recovered reading shows a limit, record and enforce the ordinary limit hold. Inferred ends do not start a new automatic account switch in this release. Preserve automatic switching for genuine events and let a verified ready state for an independently switched session supersede an obsolete account's guard. Existing switch acceptance, failure, restart and readiness semantics are outside this change.
- Under the machine's session serialization, first look up the existing accepted submit ID. For a same-session duplicate, return its original acknowledgment and generation before evaluating the guard, and never paste again. Preserve this same-process retry behavior for the new submit action. Hold the rendered payload and its writing-style version on an in-flight guarded queue entry and reuse them for the same submit ID. When acknowledging the original send, use its actual payload and version for sent history and style bookkeeping. A style change applies to the next newly dispatched submission. Keep the retained payload private and out of diagnostics. Store it in private state or strip it from both published queue projections, `sessions[].queue` and `queues`, and any sent-history projection beyond its ordinary public representation. On genuine completion of an enrolled guarded send, attach the matched machine generation to the genuine end. The hub records that exact end with its handled state even if the acknowledgment has not arrived. When an acknowledgment later matches an already handled end, settle the queue entry and sent history once without setting the turn busy again. Let the next report follow the completed turn under the existing holds. For a fresh submit, check the proof, generation and ready pane immediately before dispatch. Distinguish temporary obstacles, such as an unsent terminal draft or an unavailable read, from evidence of a newer turn or invalid generation. Refuse before typing in both cases. Keep the guard available for later retries after a temporary obstacle clears, and require a newer authenticated idle or turn-end boundary after confirmed supersession. A definite first-attempt pre-paste refusal may clear a newly assigned submit ID so Take back still works. Preserve the ID if any earlier attempt had an ambiguous outcome. Never fall back to ordinary submission when this guard is rejected. A newer genuine end can replace the guard. Deliver one entry per ordinary acknowledged turn in queue order. The scope still excludes durable recovery of a lost or interrupted submit acknowledgment, terminal input receipts and uncertain replacement transfers.

```mermaid
flowchart TD
  queued["Reviewer reports are saved while the lead works"] --> check{"Has the current turn ended?"}
  check -->|Still active or uncertain| hold["Keep the reports queued"]
  check -->|Notification or matching transcript| record["Record this turn as ended once"]
  record -->|When the lead can receive it| deliver["Deliver the next report and let the lead take its turn"]
```

### Validation

- `node --test machine/test/codex-missed-turn-end.test.js machine/test/agy-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. Test a bound Codex rollout with fake tmux and temporary files. Cover current completion, an open or newer turn, interrupted or partial evidence, missing baseline that still acknowledges ordinary submit, an app input dropped by Codex followed by a different direct-terminal turn, a confirmed empty-composer browser Enter leaving the generation enrolled, a matched provider UserMessage and a long eligible turn whose evidence spans multiple bounded scan requests, legacy and untracked inputs, genuine hook winning first, and a genuine duplicate after recovery prepares while a newer turn is active. Verify a fresh request after restart can return the same prepared end and limit reading without a new sequence or usage change, including after overlapping registry writes by a second session. Exercise a replay after a new terminal start and a guard becoming stale between proof and submit. Test explicit unsupported modes in both upgrade orders and verify ordinary events from another session still flow. Run `node connectors/export.js --check` if a manifest changes.
- `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js`. Wire a real hub and machine with fake Codex transcript and tmux boundaries. Have one acknowledged app-managed turn stay active while two reviewer results are saved. Write its successful completion without sending a hook. Verify the first result is submitted once, a retry of the recovery reply and the old genuine hook leave its active turn and second result alone, and the second result is submitted once after the first's turn ends. Cover a stale generation, a missing eligibility acknowledgment, a newer observed turn, ordinary delivery holds, and the same prepared result being fetched after restart. Test that recovery completes while the hub holds its thread lock without relying on a callback. Interleave recovery with a genuine turn end that flushes steps, and verify its ordinary event relay does not deadlock. Drop the first report submit response while keeping the machine up and verify the same ID returns the original acknowledgment before testing the stale guard. Apply a recovered usage limit and verify it holds the queue until ordinary limit expiry, including after hub restart. Trigger the queue retry after the limit expires and before the expiry sweep. Assert Continue is queued and dispatched first, and the later sweep does not duplicate it. Assert synthetic recovery starts no live switch and an ordinary genuine limit still does. Change writing style between a guarded submit and its same-ID retry and verify the first accepted payload and style version land in history and bookkeeping. While a guarded send is pending, assert that neither the thread detail nor the non-lean thread list exposes the private retry payload or style metadata through either public queue projection. Send an empty Enter through the browser terminal API during the busy enrolled turn in the two-report regression and verify the original generation still releases the queue after its matching transcript completion. Lose the first guarded submit acknowledgment, apply its genuine end, then deliver the acknowledgment and verify that the second report proceeds. Hold the next send with an unsent draft, clear the draft without starting a turn and verify retry succeeds. Verify a definite first guard refusal preserves API Take back while a previously ambiguous attempt keeps its ID. Verify metadata-only diagnostics on a rejected rollout or pane observation. A normal real end can still release the queue on the unchanged legacy path.
- Document the rollout boundary in the machine and viewer APIs and Threads guide and index. Update the connector router if its contract changes and refresh any guide source pointers shifted by implementation. Reuse existing dispatch, queue and provider interfaces where they preserve these requirements.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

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

### Round 4 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:** Use the normal queue after live recovery of an acknowledged Codex turn. Drop the new cross-service receipt and key-operation policies, replacement barrier and draft handling. Retain input-generation eligibility, durable completion preparation and suppression of late genuine duplicates for recovered turns.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Missing recovery baseline can block an otherwise ordinary submit. | upheld | Accept normally without a generation. |
| Mechanics | major | Replay after a connection drop can mistake an old completion for the current turn. | upheld | Revalidate on every pull and before the next dispatch. |
| Mechanics | major | A mixed-version recovery event can obstruct unrelated genuine events on the shared spool. | upheld | Return a prepared inferred end in the request reply and keep it off the ordinary spool. |
| Mechanics | minor | Waiting for a callback while holding a hub thread lock can time out. | upheld | Reply after local preparation and never send a callback for inferred recovery. |
| Mechanics | minor | Restart lead requires the old lead to stop. | upheld | Specify clean exit before restart. |
| Intent | minor | The implementation Spec omits the diagnostic privacy constraint. | upheld | Apply metadata-only output to success and error paths. |

### Round 5 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:** Pull a locally prepared end instead of sending a callback, recheck it on every request and before the first post-recovery send, preserve ordinary Submit when the baseline is unavailable, and make the documentation and diagnostic boundaries explicit.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A valid account switch can strand Carry on behind the prior recovery guard. | upheld | Matching switch-ready clears the obsolete account proof before normal delivery. |
| Mechanics | major | Genuine hook and step relay can wait on the hub while holding the machine session lock. | upheld | Spool locally under serialization and relay only after release. |
| Mechanics | major | A guarded retry can reject the submission the same guard already allowed. | upheld | Return the original accepted receipt before checking proof for any new paste. |
| Mechanics | major | Concurrent registry writes can overwrite persisted recovery with an older snapshot. | upheld | Order shared snapshots and publication; cover another session's overlapping write. |

### Round 6 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:** Preserve the matching account-switch ready path and same-ID retries. Order shared persistence and keep genuine hook relay out of machine session locks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A late acknowledgment can reopen a completed guarded submission. | upheld | Correlate genuine ends and receipts by generation before setting busy state. |
| Mechanics | major | Temporarily obstructed proof can leave the next report queued indefinitely. | upheld | Recheck the same guard after a temporary obstacle clears. |
| Mechanics | major | Restart can lose the scheduled account switch while retaining its hold. | upheld | Persist the switch request and original limit and reconcile independently of the hold. |
| Mechanics | minor | A first definite pre-paste guard refusal can disable Take back. | upheld | Clear only a new submit ID that has never had an ambiguous attempt. |

### Round 7 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:** Reconcile an already applied genuine end with the matching delayed acknowledgment. Retry temporary guard obstructions without waiting for a turn that never started. Resume a pending switch on restart and preserve Take back after a definite first pre-paste refusal.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A machine restart can leave an accepted switch without a runner. | upheld | Restore a verified resumed switch, fail a provably pre-respawn switch, or use the existing failed-resume path for uncertain panes. |
| Mechanics | major | Switch-ready can win the race with acceptance and leave the hub on the old account. | upheld | Matching ready commits the destination and history exactly once before Carry on. |
| Mechanics | major | The first completed turn after the input boundary can be a different terminal input. | upheld | Require a provider-turn-bound user item that matches the rendered app input. Verified the hearth rollout includes `item_completed` / `UserMessage` with `turn_id` and text content. |

### Round 8 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:** Match the actual provider user input to the acknowledged app input, recover or fail machine-side switches after restart, and settle the destination account once even when ready reaches the hub before acknowledgment.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | New crash-safe live switching extends beyond the missed-end fix. | upheld | Remove the new switch orchestration. Recovered limits retain the ordinary hold and expiry path. |
| Mechanics | major | Switch acceptance and readiness were conflated. | upheld | Remove the new live-switch path for inferred ends. Existing genuine events keep their path. |
| Mechanics | major | A failed pre-respawn switch could invalidate the original proof without a replacement. | upheld | Inferred limits retain their proof under the ordinary limit hold and do not initiate a switch. |
| Mechanics | major | A bounded reader that starts over cannot reach the end of a long turn. | upheld | Keep a generation-bound cursor and bounded accumulated evidence across requests. |
| Mechanics | major | A retry after a style change can log a payload different from the accepted send. | upheld | Pin text and style version for an in-flight guarded ID and settle history from that payload. |

### Round 9 — 2026-12-06
**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:** Leave account-switch orchestration to the existing switch work. Enforce ordinary limit expiry for recovered limits, advance bounded scans across polls, and retain the accepted send's payload on an in-flight same-ID retry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The queue timer can overtake the recovered limit's Continue message. | upheld | Settle expiry and queue order under the thread lock before dispatch. |
| Mechanics | major | Empty browser Enter can invalidate an eligible turn with no replacement hook. | upheld | Suspend during the operation and preserve the original generation on confirmed no-op. |
| Mechanics | minor | Both public queue projections can expose the stored retry text and style. | upheld | Keep them private and assert both projections omit them. |

### Round 10 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 9:** Preserve enrollment on confirmed empty Enter, settle a recovered limit before queue dispatch, and keep private retry fields out of both public queue views.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | The empty Enter machine test alone cannot catch changes in the browser terminal route. | upheld | Exercise the browser terminal key API in the two-report hub regression. |
| Mechanics | minor | The thread detail can be safe while the non-lean list leaks private retry fields. | upheld | Assert both API responses while an attempt is pending. |

## Prior Work

PR #328 added turn-end timing. The existing Antigravity fallback is an example of the polling seam. Neither implements Codex recovery.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Codex rollout evidence and machine recovery | `machine/service.js`, `machine/lib/managed-turns.js`, `connectors/codex/`, `connectors/contract.js`, `machine/test/codex-missed-turn-end.test.js` | standard gemini-4-hydrogen | wc-9a0ded45f298-worker | Approved machine command and connector export check | done |
| T2 | tricky — Hub queue recovery and delivery | `viewer/app/sessions.js`, `viewer/app/routes.js`, `viewer/app/views.js`, other viewer app modules only as needed | standard gemini-4-hydrogen | wc-9a0ded45f298-worker-2 | `node --test viewer/test/app-hub.test.js` | done |
| T3 | tricky — Real hub/machine regression and upgrade orders | `viewer/test/app-codex-missed-turn-end.test.js` | standard gemini-4-hydrogen | wc-9a0ded45f298-worker-3 | Approved viewer command | done |
| T4 | Document recovery boundary and remap guide citations | `machine/API.md`, `viewer/app/API.md`, `docs/guide/`, `connectors/README.md` | standard gemini-4-hydrogen | wc-9a0ded45f298-worker-4 | `git diff --check` and guide citation audit | done |
| T5 | Preserve the existing submit-ID regression through legacy fallback | `viewer/test/app-hub.test.js` | sub-lead gpt-6.2-sol | wc-9a0ded45f298-sub-lead | Approved viewer command | done |
| T6 | Correlate genuine end generation with its provider turn | `connectors/codex/managed-turn.js`, `machine/test/codex-missed-turn-end.test.js` | sub-lead gpt-6.2-sol | wc-9a0ded45f298-sub-lead | Approved machine command and connector export check | done |
| T7 | Preserve the ordinary provider limit path | `viewer/app/sessions.js` | sub-lead gpt-6.2-sol | wc-9a0ded45f298-sub-lead | `node --test viewer/test/app-switch.test.js` | done |
| T8 | tricky — Bound actual rollout reads per request | `connectors/codex/managed-turn.js`, `machine/test/codex-missed-turn-end.test.js`, Threads guide citations | standard gemini-4-hydrogen | wc-9a0ded45f298-worker-5 | Approved machine command and connector export check | done |
| T9 | tricky — Verify local hook step flush and post-lock relay | `machine/test/steps-turn-end.test.js` | light gemini-4-hydrogen | wc-9a0ded45f298-worker-6 | Focused step flush and Codex machine tests | done |

## Log

- 2026-12-06. Ready check passed on hearth. Session list confirmed reachability, both services started after the canonical checkout reached `2c7f972bc`, and Codex preflight reported a fresh token. The hub rechecks readiness on Start building.

- 2026-12-06. Collin chose Keep going on the second pause. Reset the review budget and check the saved revision.

- 2026-12-06. Paused at the review budget after Keep going. The plan includes the recovered-limit timer and empty-key fixes and awaits a clean review.

- 2026-12-06. Collin chose Keep going. Reset the review budget and review the saved revision.

- 2026-12-06. Paused after the review budget following the split. All findings from the last review are incorporated. The plan is still awaiting a clean review.

- 2026-12-06. Collin chose to split interrupted delivery. Added the cases from the full proposal at `edd42ec61` to unopened thread `be08d1874a10`. Earlier review resolutions remain as history. This Spec keeps the original acknowledged-turn regression and ordinary FIFO delivery.
- 2026-12-06. On hearth the last matching bridge, machine receipt and hub application for the affected lead were at 08:03:46 UTC. Four later Codex completions had no matching turn-end trace through 08:47 UTC. Two reports saved at 08:08 and 08:10 were still queued around 08:46. Evidence establishes a stale busy state. It leaves the notification's point of failure open.
- 2026-12-06 — T1 accepted (band: self): machine and connector diff reviewed through `784d48b1a`. Re-ran approved machine tests (205 passed, 0 failed) and connector export check. Synthetic probes verified that a distinct second turn is superseded and a guarded send waits for scan catch-up.
- 2026-12-06 — Choice: T1, connector contract. Five optional machine members and a Codex hub capability marker avoid changing generated registry data.
- 2026-12-06 — Choice: T1, private enrollment. The machine persists one mode-0600 digest key, shared by concurrent callers and reloaded on restart.
- 2026-12-06 — Choice: T1, machine serialization. Input and hook preparation use ordered per-session locks, with ordinary event relay after preparation.
- 2026-12-06 — Choice: T1, rollout scan. Each request scans up to 256 KiB with a 4 MiB maximum record. The machine keeps the latest 32 suppressed provider turn IDs.
- 2026-12-06 — T2 accepted (band: self): hub diff reviewed through `592151121`. The initial test branch lacked the T1 connector marker. Re-ran `viewer/test/app-hub.test.js` with both implementations together (160 passed, 0 failed).
- 2026-12-06 — Choice: T2, queue retry metadata. Keep rendered text, style version and the distinction between a legacy fallback and ambiguous managed submission on the private queue entry, scoped to its session.
- 2026-12-06 — Choice: T2, acknowledgment fencing. Keep the most recent 20 handled generations and use the numeric turn-end sequence for ordering.
- 2026-12-06 — Choice: T2, superseded guard. Allow an ambiguous same-ID receipt lookup and hold new ordinary sends until an authenticated boundary.
- 2026-12-06 — T5 accepted. The existing hub regression now verifies all three ordered versioned-to-legacy request pairs, same-ID retry, a fresh ID on the next message, and actual paste results.
- 2026-12-06 — T4 accepted (band: scout): reviewed `8606865e5` against the implemented machine and hub contract. Reran diff check and the audit of 1,078 guide citations. The remap updated 43 shifted references.
- 2026-12-06 — Choice: T4, routing and guide. Added the managed-turn helper to the machine router and a dedicated Threads FAQ with the legacy exit-and-restart procedure.
- 2026-12-06 — Choice: T4, citation remap. Mapped three citations intersecting changed hunks by their original claim after remapping unchanged source lines.
- 2026-12-06 — T6 accepted. A genuine hook for another provider turn with the same text no longer claims the enrolled generation. The synthetic regression failed on the previous correlation and passed after `eb037c710`. The approved machine suite passed all 206 tests and connector export exited 0.
- 2026-12-06 — Choice: T6, genuine correlation. Reuse the bounded rollout reader to identify the hook's provider turn before attaching a managed generation. A genuine hook still goes through ordinary event preparation when it cannot be correlated.
- 2026-12-06 — T7 accepted. The genuine-switch suite initially failed because early settlement inserted Continue on an ordinary Gemini delivery. Scoped that settlement and new sequence tracking to managed turns, and required an ID and numeric sequence on prepared recovery replies. The same suite then passed 15 tests.
- 2026-12-06 — T3 accepted (band: self). Reviewed and integrated the real hub and machine tests. The approved viewer command passed 170 tests. The later strengthened stale-response and missing-enrollment checks also passed on their own. The final fixture uses process-wide fake launch commands.
- 2026-12-06 — Choice: T3, integration boundaries. Use an isolated machine proxy for the real hub's authenticated requests and read durable fixture state to assert event/ack order and private queue data while pending.
- 2026-12-06 — Verification 1 found one must-fix read-budget gap. Both lanes passed the approved machine and hub commands. See REMEDIATION-1.md.
- 2026-12-06 — T8 accepted (band: self): reviewed `04309802a` and independently passed all 208 approved machine tests and connector export. The old reader took 172,387,085 bytes in an independent dense synthetic scan. The same repaired probe read 262,144 bytes, then 198,189 bytes and completed.
- 2026-12-06 — Choice: T8, partial records. Keep partial chunks in a private weakly keyed buffer, copy short tails so they do not retain a whole read window, and resume from the complete-row offset after a restart.
- 2026-12-06 — The full run on `938d3ba88` passed seven suites. The isolated machine step flush test was the only failure. See REMEDIATION-2.md for the exact summary and baseline comparison.
- 2026-12-06 — T9 accepted (band: self): reviewed `80393c80e` and independently ran the corrected step flush test and recovery tests together. All 26 passed. The original step flush test passed on the comparison base.
