---
slug: thread-11075c7c41de
status: planning
created: 2026-12-23
---

# Fix native project-lead tools

**Idea:** `IDEA.md`

## Open Questions

None for the user so far.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 1 | Busy thread reads can fail | Bound work and response size while preserving access to older entries. Check existing pagination and caller compatibility. | Yes | Pending |
| 2 | Native tool discovery omits escalation cards | Trace card visibility and closure through existing project-lead authority checks. | Yes | Pending |
| 3 | Six reported missing actions are declared in the checkout | Verify native discovery and dispatch in the supported runtime and identify any version mismatch before changing these actions. | Yes | Pending |

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Use Thorough mode and cover all three reported gaps. | The user selected Thorough and confirmed the scope. | user |

## Spec

- Make busy thread reads usable within the existing project access rules.
- Expose question, needs, resolve, and retract through the native project-lead tools where the existing policy permits them, including delegated follow updates.
- Check the running tool set for save idea, board move, board group, edit stub, memory save, and memory correct. Fix any remaining gap through the existing scoped operations.

## Accepted Risks

None recorded.

## Check Once Built

None recorded.

## Review Rounds

Pending.
