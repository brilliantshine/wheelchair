---
slug: projects-agents-sidebars
status: planning
created: 2026-12-05
---

# Collapsible sidebars on Projects and Agents

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 1 | The Agents page refreshes its tree and details regularly. | Confirm where to keep toggle focus, selection and state across refreshes, and how the tree and terminal respond to width changes. | No | Mapping |

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Match the desktop Threads hide and show controls on Projects and Agents. | Confirmed in the idea. | user |
| 2 | Use Thorough mode. | Covers verification of access to hidden panels and existing layouts. | user |
| 3 | Use the existing Threads edge tab as the visual reference and skip new mockups. | The feature repeats an existing control on the same kinds of pane edges. | defaulted |

## Spec

The Projects and Machines sidebar and the Agents lead list and details panel each get an independent desktop toggle. Match the existing Threads edge tab, with its 900 CSS pixel breakpoint, keyboard access, and touch access on wide screens. Save each panel's setting per browser. Collapsing a panel frees its space for the main content and preserves what is selected. Keep the current narrow screen navigation.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log
