---
slug: assistant-updates
status: planning
created: 2026-12-04
---

# Automatic updates from the personal assistant

**Idea:** `IDEA.md`

**Map:** `MAP.md`

## Open Questions

### Q1. When should updates appear in the assistant chat?

- **Context** A thread can finish or need attention even while the assistant is busy or stopped. The hub knows which thread changed and can link to it.
- **Options** Post short notices as changes arrive, or collect changes for the assistant to explain together when it is available.
- **Recommendation** Post short notices as changes arrive. That makes an actionable update visible while the assistant is busy or stopped, and Collin can ask for context when he needs it.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | A thread can change on a remote machine or in a hub sweep. | Check where a notice can be recorded once and shown in chat, including across reconnects and assistant lifecycle changes. | Q1 | Mapped the write and replay paths. Specify persistence and deduplication after the notice format is settled. |
| 2 | A project lead may be live, busy, stopped, or absent. | Check how the assistant can identify the right lead, get a reply, and fall back to thread history when a lead is unavailable. | No | Mapped the project identity, permissions, and queue. Consultation needs a way to match replies to requests. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Collin selected Thorough. | user |
| 2 | Surface changes from threads across projects in the personal assistant conversation. | Collin confirmed updates for finished, stalled, and needs-attention threads. | user |
| 3 | Check with an available project lead first when asked about its project. Keep the assistant's access to threads across projects. | Collin confirmed both the lead-first rule and access to thread details. | user |
| 4 | Use the project identity Wheelchair already uses for project leads, including the machine and multi-repo project ID where relevant. | Two machines can have the same checkout path, and member repos can belong to a different project identity. `MAP.md`, Project lead consultation. | defaulted |
| 5 | Give an available project lead a bounded time to reply. If it doesn't reply in time, answer from the threads and say the lead hasn't replied. | A queued message can wait behind a lead's current work or a prompt for input. `MAP.md`, Project lead consultation. | defaulted |

## Spec

Follow Deferred row 2 in `docs/plans/personal-assistant/PLAN.md`. The UI and action fixes from that plan were handled separately in PR #309.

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
