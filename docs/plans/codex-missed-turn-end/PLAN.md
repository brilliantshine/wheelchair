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

## Spec

### Eligibility and evidence

- Scope recovery to ordinary project thread leads using the Codex connector, with a live ready pane and a rollout already bound to the session by existing hook handling. Enroll app-managed normal submissions from an idle pane, including internal results, after the change is running on both services. The startup turn, a pre-upgrade in-flight turn, unbound rollouts, provider changes, and untracked terminal input have no eligible input boundary. For those cases retain normal hook behavior. The repair for an already stuck pre-upgrade session is the existing replacement-lead path.
- Before sending Enter for an eligible submission, store an opaque input generation associated with its hub submission ID, the managed session and provider thread, the bound rollout's file identity, and the byte boundary at the end of its complete records. Arm recovery only after the machine durably records that it submitted the input. The hub records the expected generation and busy state when it durably acknowledges that submission. Invalidate the old generation before new input can supersede it, including browser-terminal Enter or C-m and Send now, and before compaction or a runtime/account change. Serialize this with normal submissions, event preparation, and recovery for that session and with hub turn updates. Cover the browser route and its machine counterpart. Direct input outside Wheelchair that cannot be correlated is outside recovery.
- During readiness polling, inspect only bounded, complete records in the same bound rollout after the saved boundary. The first new main-thread start anchors the generation to a Codex turn ID. Require one unambiguous started turn and a successful matching `task_complete` for that ID, followed by the existing idle grace with a ready pane and an empty composer. Recheck the same generation, file, pane and transcript for newer starts before preparing completion. Reject a newer start even if it also completed, as well as ambiguous, truncated, replaced or interrupted evidence. Missing evidence leaves the ordinary hook path available. Honor usage, permission, compaction and other existing delivery holds. Keep provider interpretation in the connector and preserve Antigravity and other connectors' existing checks.
- Use bounded private metadata for correlation. Keep the Codex turn ID separate from the hub's numeric event ordering fields. Diagnostics may record turn identities, times, and outcomes, but contain no prompts, transcript text, or tool output. The source of the missing notification remains open.

### Apply one completion and resume delivery

- Route the inferred completion through the normal authenticated, durable machine event path. Elect exactly one completion for the managed session, input generation, and provider turn key. Use the same machine serialization for polling and real hook preparation, including the raw offline replay path. The first valid completion to prepare persists its event identity, sequence and disposition before effects depend on it. If a process stops between preparation and spooling, startup restores or replays the same event identity. If the original hook wins, normal turn-end processing applies. If inference wins, a matching late real hook is a duplicate even during a later turn or after service restart. Drop it before it allocates another sequence or changes usage, permission, report or activity state. A proposal that was stale or never prepared cannot suppress the genuine end. Unrelated hooks and provider failures keep their existing handling.
- Under the hub thread lock, apply a recovered event only when its generation matches the current acknowledged busy turn. Persist acceptance before trying the queue. If recovery reaches the hub before acknowledgment of the input, defer it durably until input acceptance is known. Reject obsolete or duplicate events before any queue or turn-state effects. Preserve enough accepted provider-turn identities on both services to reject delayed events while the session is still live. Keep network relay off the machine session lock so an event that releases a queued submit cannot wait on itself.
- Use the ordinary FIFO queue and allow each accepted report to start one turn. Save the queue entry's stable submission identity before dispatch and record the machine's acceptance before acknowledging it. On restart or lost acknowledgement of a report released by recovery, an accepted ID returns its original acceptance without typing again. A definitely unsent request can be retried under the same identity. An interrupted dispatch whose acceptance cannot be established remains queued and follows an explicit delivery-error path without a blind re-paste. A restart after an acknowledged send or an accepted completion must converge automatically. If a submit already ended before its acknowledgement is processed, retain that end and do not restore a busy marker. Keep sent history and queue removal consistent with the accepted submission, and keep the second report behind the first report's turn and all existing holds. No handoff logic or new user control is required.

### Validation

- `node --test machine/test/codex-missed-turn-end.test.js machine/test/agy-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. Add the Codex machine tests with fake tmux and temporary rollout files. Exercise successful recovery, open and newer turns, partial and replaced rollout data, missing baseline, browser input, interleaving with submission, late real hooks in both orders, and machine restart with an already prepared completion. Assert the rejected paths cannot release or change a newer turn. Run `node connectors/export.js --check` if a manifest changes.
- `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js`. Add a regression using the real machine and hub fixture pattern. Save two reviewer results while a bound lead is still active. Write the matching completion without sending the live hook. Allow recovery and assert the first result is submitted once. Replay the old hook while the first report's turn is active and verify the second remains queued. End that turn and verify the second result and sent history each appear once. Restart the hub and machine around event application and a lost submit acknowledgement. Cover an ambiguous dispatch, a completion before the submit acknowledgement, and a delivery hold.
- Update the connector contract and its router if the optional interface changes. Document the behavior and its rollout boundary in the machine and viewer APIs, the Threads guide, and the guide index.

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

## Prior Work

PR #328 added turn-end timing. The existing Antigravity fallback is an example of the polling seam. Neither implements Codex recovery.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-06. On hearth the last matching bridge, machine receipt and hub application for the affected lead were at 08:03:46 UTC. Four later Codex completions had no matching turn-end trace through 08:47 UTC. Two reports saved at 08:08 and 08:10 were still queued around 08:46. Evidence establishes a stale busy state. It leaves the notification's point of failure open.
