---
slug: lead-silent-stops
status: planning
created: 2026-12-05
---

# Keep leads moving when work is still waiting

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

### Agree the mockups

Review the chat control for marking a request for follow-through, and the card shown if the lead still stops after a reminder.

## Watch List

Empty. W1 settled in D6.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough mode and cover early lead stops and missed turn ends. | Both can leave the thread waiting for the user to prompt it again. | user |
| D2 | Use evidence from the current turn before recovering it. Recognize user and agent waits, queued input, and holds. | Recovery must respect the activity already underway. | defaulted |
| D3 | Give the lead one automatic reminder before showing that it stopped. | One attempt can resume the work without leaving the user waiting through repeated nudges. | defaulted |
| D4 | Let the user mark a chat request for follow-through. | Work can begin in chat. An explicit choice gives Wheelchair a reliable signal and keeps ordinary chat natural. | user |
| D5 | Apply the mark to the message being composed and keep regular Send as the default. | The user can ask a question in the same thread without turning it into a task. | defaulted |
| D6 | Add missed turn-end recovery first for Codex sessions with an already bound rollout. Preserve Antigravity and Kimi behavior. | Codex records a completion event. The first Codex turn has no bound rollout, and the checked Claude and Pi records do not establish a comparable completion signal. | defaulted |

## Spec

### Lead ends a turn with work waiting

Start from workflow events Wheelchair can identify, including accepted build approval. Keep track of the step owed to the thread. On turn end, give normal delivery and state updates time to settle. If the step still needs attention, the lead is idle, and it has no legitimate wait, ask it to continue the authorized work once. If the reminder ends with the step still waiting, show a card naming the work that stalled. A late completion or normal handoff clears the corresponding stall state. The tests should exercise recovery and the legitimate waits mapped in MAP.md §3.

### Mark a chat request for follow-through

Offer a per-message choice in the normal thread composer. Keep the mark with the message through queuing and delivery. If a queued message is taken back, it must not start a follow-through check. Ordinary chat, including chat in the same thread, carries no mark by default.

Once delivered, the marked request gives Wheelchair an explicit reason to check that the lead followed through. Finishing the work or giving a concrete blocked outcome settles the request. An open question, delegated work in progress, or a running command pauses the check while the lead waits. The app needs a way to associate the lead's outcome with the marked request without relying on prose. The design must account for a lead that forgets to record the outcome, so the app can prompt it once to reconcile its state without asking it to redo work.

### Wheelchair misses a turn end

For a Codex session with a bound rollout, take a file identity and complete-row position before sending an ordinary turn through Wheelchair. Tie that position to the accepted submission. Look only at newly appended complete records for the current turn. Require matching start and successful completion evidence and a ready pane that stays ready through the existing recovery grace period. A missing or replaced file, a partial row, conflicting turns, interrupted work, a permission prompt, or an unbound session supplies insufficient evidence.

A late real hook and the inferred completion must be correlated before either mutates the current turn, advances its end sequence, copies steps as final, or releases queued input. Confirm that the supported Codex notify payload and rollout expose the same stable turn identity, using metadata only. Use that identity together with the bound session and the local submission generation. If stable identity or successful completion cannot be established for a given turn, leave transcript recovery disabled for it. An arrival-order sequence or unchanged file length alone cannot establish that a late hook belongs to the previous turn. Persist the accepted identity and completion state as needed to survive restart; recheck the active generation at the point of recovery. Pass accepted recovery through the normal machine and hub turn-end handling, including transcript flush and delivery. Keep normal hook behavior for older payloads outside recovery eligibility.

Keep the existing Antigravity pane/transcript fallback and Kimi wire polling. First Codex turns without a bound rollout and Claude/Pi misses have no new automatic recovery path in this plan. Evidence: `connectors/codex/machine.js:140-148,190-196`, `connectors/codex/hub.js:48`, `machine/test/aside-probe.sh:91`, `connectors/agy/machine.js:272-294`, `connectors/kimi/machine.js:188-230`.

Use the isolated service test pattern in `machine/test/agy-submit-recovery.test.js`. Cover a missed hook with queued input, real-before-recovery and real-after-recovery, including after the next delivery starts, and recovery across restart. Exercise unbound, ambiguous, interrupted, partial, and replaced file cases. Include a focused fixture for the paired Codex notification and rollout evidence, with all message text synthetic.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-05 Scope confirmed. Existing quiet-turn suite passed 29 tests and explicitly excludes the lead from its current rule.
