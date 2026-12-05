---
slug: assistant-updates
status: planning
created: 2026-12-04
---

# Automatic updates from the personal assistant

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | A thread can change on a remote machine or in a hub sweep. | Check where a notice can be recorded once and shown in chat, including across reconnects and assistant lifecycle changes. Compare hub-written notices with batched assistant turns. | No | Mapping |
| 2 | A project lead may be live, busy, stopped, or absent. | Check how the assistant can identify the right lead, get a reply, and fall back to thread history when a lead is unavailable. | No | Mapping |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Collin selected Thorough. | user |
| 2 | Surface changes from threads across projects in the personal assistant conversation. | Collin confirmed updates for finished, stalled, and needs-attention threads. | user |
| 3 | Check with an available project lead first when asked about its project. Keep the assistant's access to threads across projects. | Collin confirmed both the lead-first rule and access to thread details. | user |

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
