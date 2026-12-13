---
slug: responsive-terminal-typing
status: planning
created: 2026-12-12
---

# Make terminal typing responsive

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | The browser sends keys in a series of individual requests. | Measure request and echo latency separately to locate the bottleneck. | Yes | Awaiting the terminal map. |
| 2 | A buffered queue draft can block Enter. | Find how a person can take over without losing or accidentally sending the app's draft. | Yes | Awaiting the terminal map. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Collin chose to cover input responsiveness and interactions with queued messages and warnings together. | user |
| 2 | Confirm the scope in IDEA.md. | Typing and Enter should work when taking over a running agent. View mode stays as it is. | user |

## Spec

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
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
