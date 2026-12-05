---
slug: lead-silent-stops
status: planning
created: 2026-12-05
---

# Keep leads moving when work is still waiting

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

### Q1. Should you be able to mark a chat message as work to follow through on?

- **Context.** Wheelchair can recognize actions like Start building. A regular chat message can be a request to act or a question answered in prose. The hub cannot reliably tell which from thread state alone (MAP.md §3).
- **Options.** Recover from known workflow actions only, or also let the user explicitly mark a chat request for follow-through.
- **Recommendation.** Include the explicit option. It would cover requests that start in chat while letting ordinary conversation end naturally.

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

## Spec

### Lead ends a turn with work waiting

Start from workflow events Wheelchair can identify, including accepted build approval. Keep track of the step owed to the thread. On turn end, give normal delivery and state updates time to settle. If the step still needs attention, the lead is idle, and it has no legitimate wait, ask it to continue the authorized work once. If the reminder ends with the step still waiting, show a card naming the work that stalled. A late completion or normal handoff clears the corresponding stall state. The tests should exercise recovery and the legitimate waits mapped in MAP.md §3.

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
