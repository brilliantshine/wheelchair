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
| 11 | Ship recovery of acknowledged ordinary Codex turns here. Move interrupted input, delivery receipts and replacement ordering to Recover lead message delivery after a restart. | Collin chose Split it off. The hearth regression can be exercised without changing delivery policy when an input response is missing. | idea-change |

## Spec

### Eligible turns

- Recover leads in regular Codex project threads with a ready live session and a rollout already bound by the existing hook. Enroll ordinary app submissions that the hub has acknowledged and durably saved as busy, including the submissions of saved results. The startup turn, turns started before deployment, unbound sessions, Send now, browser-terminal Enter, direct terminal inputs and other provider paths remain outside recovery. On an already stuck pre-upgrade session use Restart lead.
- Use a dedicated, hub-authenticated submit action on the machine, outside legacy submit path matching. Use it for normal delivery to these leads, with the same queue and paste semantics as ordinary Submit. Before pressing Enter from a ready idle pane, record the bound rollout identity and the byte boundary after its last complete row. Tie it to a machine input generation, session identity and submit ID. Return the generation only after sending the input and saving the enrollment, and save it at the hub when ordinary submit acknowledgment is applied. A machine that explicitly does not support the action can use the existing legacy path. A timed-out or otherwise ambiguous action cannot establish eligibility or trigger an immediate fallback send. General lost-receipt recovery remains in the follow-up.
- Invalidate inference for the affected generation before passing through Send now, potentially submitting browser keys, compaction, account/runtime changes or other input that can supersede the turn. Serialize with the head of the queue, the hub thread lock and the machine's per-session input/event preparation. An excluded interactive turn keeps existing genuine-hook handling. No new ordering, receipt or submission policy is needed for browser input in this release.
- The hub queue retry path can request recovery when there is a pending entry, the hub still marks the eligible acknowledgment busy, and neither side has an active hold. Make a bounded machine-side check under session serialization. The Codex connector scans complete main-rollout records after the input boundary, in the same bound file. Require a uniquely matched `task_started` and successful `task_complete` for the same turn, no subsequent distinct start, and an idle ready pane with an empty composer through the existing idle grace. Recheck this evidence and generation when preparing a completion. Any newer start without a new acknowledged app generation, active turn, failed or interrupted turn, ambiguous or replaced file, or missing qualification leaves the queue to normal delivery. Never infer from transcript freshness, timestamps or earlier completed turns alone.

### Complete the turn once

- For an eligible request, serialize completion preparation against genuine turn ends and input on the same machine session, including raw offline hook preparation. If the genuine end already won, keep its normal effect and do not synthesize another. When inference wins, persist a prepared end envelope with one delivery ID, the machine generation and sequence, Codex provider turn ID, and any applicable usage/limit reading together with its cursor update. Use the existing machine event spool and restore the prepared envelope if restart interrupted publication. Relay outside the machine lock. Do not read usage from a later turn. Drop a late genuine hook matching a recorded recovered turn before it allocates a sequence or changes activity, usage, or permission state. Keep that record across restart for as long as the session can receive such a hook. Other genuine hooks follow existing behavior. Distinguish provider IDs from the hub's numeric sequencing fields.
- Give recovery events a versioned machine-authenticated hub endpoint that older hubs reject before turn or usage effects. Treat an unsupported receiver as retryable for an already prepared event. Under the hub thread lock, require the same current, acknowledged, eligible busy generation before applying an inferred end. Save its normal ended state and delivery deduplication before the usual queue code runs. Reject inference for superseded or ineligible generations without side effects. Run existing holds after an accepted end, including a limit learned from that end. Deliver one queued entry per turn, in order. In an ordinary acknowledged delivery, replaying the recovered event or receiving the matching genuine hook must not yield a second report delivery. Deliberately leave lost acknowledgments, uncertain in-progress dispatch across restart, browser input reconciliation, and queue transfers to a replacement out of this implementation.

### Validation

- `node --test machine/test/codex-missed-turn-end.test.js machine/test/agy-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. Test a bound Codex rollout with fake tmux and temporary files. Cover current completion, an open or newer turn, interrupted or partial evidence, missing baseline, legacy and untracked inputs, genuine hook winning first, and a genuine duplicate after recovery prepares while a newer turn is active. Verify a restart can replay the prepared end and a reached-limit reading without a new sequence or usage change. Test explicit unsupported modes in both upgrade orders. Run `node connectors/export.js --check` if a manifest changes.
- `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js`. Wire a real hub and machine with fake Codex transcript and tmux boundaries. Have one acknowledged app-managed turn stay active while two reviewer results are saved. Write its successful completion without sending a hook. Verify the first result is submitted once, a recovered event replay and the old genuine hook leave its active turn and second result alone, and the second result is submitted once after the first's turn ends. Cover a stale generation, a missing eligibility acknowledgment, a newer observed turn, ordinary delivery holds, and the same prepared envelope being delivered after restart. A normal real end can still release the queue on the unchanged legacy path.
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

## Prior Work

PR #328 added turn-end timing. The existing Antigravity fallback is an example of the polling seam. Neither implements Codex recovery.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-06. Collin chose to split interrupted delivery. Added the cases from the full proposal at `edd42ec61` to unopened thread `be08d1874a10`. Earlier review resolutions remain as history. This Spec keeps the original acknowledged-turn regression and ordinary FIFO delivery.
- 2026-12-06. On hearth the last matching bridge, machine receipt and hub application for the affected lead were at 08:03:46 UTC. Four later Codex completions had no matching turn-end trace through 08:47 UTC. Two reports saved at 08:08 and 08:10 were still queued around 08:46. Evidence establishes a stale busy state. It leaves the notification's point of failure open.
