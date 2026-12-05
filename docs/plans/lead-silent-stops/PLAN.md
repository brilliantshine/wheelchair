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

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Some connectors depend on a hook to know a turn ended. | Check which connectors expose reliable, current-turn completion evidence and how it can share the existing recovery path without racing a real hook. | The scope includes missed turn ends. | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough mode and cover early lead stops and missed turn ends. | Both can leave the thread waiting for the user to prompt it again. | user |
| D2 | Use evidence from the current turn before recovering it. Recognize user and agent waits, queued input, and holds. | Recovery must respect the activity already underway. | defaulted |
| D3 | Give the lead one automatic reminder before showing that it stopped. | One attempt can resume the work without leaving the user waiting through repeated nudges. | defaulted |
| D4 | Let the user mark a chat request for follow-through. | Work can begin in chat. An explicit choice gives Wheelchair a reliable signal and keeps ordinary chat natural. | user |
| D5 | Apply the mark to the message being composed and keep regular Send as the default. | The user can ask a question in the same thread without turning it into a task. | defaulted |

## Spec

### Lead ends a turn with work waiting

Start from workflow events Wheelchair can identify, including accepted build approval. Keep track of the step owed to the thread. On turn end, give normal delivery and state updates time to settle. If the step still needs attention, the lead is idle, and it has no legitimate wait, ask it to continue the authorized work once. If the reminder ends with the step still waiting, show a card naming the work that stalled. A late completion or normal handoff clears the corresponding stall state. The tests should exercise recovery and the legitimate waits mapped in MAP.md §3.

### Mark a chat request for follow-through

Offer a per-message choice in the normal thread composer. Keep the mark with the message through queuing and delivery. If a queued message is taken back, it must not start a follow-through check. Ordinary chat, including chat in the same thread, carries no mark by default.

Once delivered, the marked request gives Wheelchair an explicit reason to check that the lead followed through. Finishing the work or giving a concrete blocked outcome settles the request. An open question, delegated work in progress, or a running command pauses the check while the lead waits. The app needs a way to associate the lead's outcome with the marked request without relying on prose. The design must account for a lead that forgets to record the outcome, so the app can prompt it once to reconcile its state without asking it to redo work.

### Wheelchair misses a turn end

Recover from connector evidence that the same turn has actually finished, then send the signal through the ordinary turn-end path. That path must process the completion once when a real hook arrives late or a new turn has already started. Connector coverage and validation are pending W1.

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
