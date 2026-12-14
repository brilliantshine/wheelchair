---
slug: project-lead-thread-updates
status: planning
created: 2026-12-13
---

# Follow thread updates as they happen

**Idea** [IDEA.md](IDEA.md)

## Open Questions

### Q1. Should followed updates appear in project-lead chat?

- **Context** The project lead receives questions, blockers, and completion either way. The source thread already shows those changes.
- **Options** Keep project-lead chat focused on conversations with Collin, or show a short app-generated line in project-lead chat for each delivered update.
- **Recommendation** Keep chat quiet. Collin can ask the project lead what has changed, and the source thread remains available for details.

### Q2. Agree the mockups

Confirm how people see and open the followed threads on mobile and desktop.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Thread changes and project-lead delivery have separate persistence paths | Compare where follow records, pending updates, and delivery progress should live and how recovery avoids gaps | | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning. | This feature supplies updates for the next package part. | user |
| D2 | Confirm the scope in IDEA.md. | Following and update delivery are the first package part. | user |

## Spec

### Settled scope

- Follow and unfollow specific threads through the project lead, within its own project.
- Deliver questions that need an answer, blockers, and completion when they occur. Retain subscriptions and updates pending delivery across restarts.
- Give Collin a place to see which threads are followed.
- Update the relevant user guide page and its index for the new behavior.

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
