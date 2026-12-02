---
slug: sidebar-collapse-buttons
status: planning
created: 2026-12-02
---

# Redesign the thread page sidebar collapse buttons

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: Agree the mockups
- **Context:** Collin asked for visual mockups of alternative sidebar collapse controls on the thread page (desktop >= 900px) before choosing a design. A designer session is producing three options (header sidebar icons, divider edge tabs, and borderless icons in place).
- **Options:** Pick one of the mockup options (or iterate on it) and agree on the final mockup files.
- **Recommendation:** Waiting for designer mockups and Collin's feedback.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Overlap with e082234c5c05: Keep both left and right sidebar collapse buttons in this plan (shared work: left thread list `.col-list` on the thread page; e082234c5c05 is adding search/sort below `.list-head` and not changing `#list-collapse`). (overlap card b55497a5-b7db-4467-9f72-75fc38a6b20b) | Their toolbar sits below `.list-head` and leaves the collapse button untouched, so both changes fit together. | user |
| 2 | Overlap with 593edb26ba91: Keep both left and right sidebar collapse buttons in this plan (shared work: right files panel `.col-side` on the thread page; 593edb26ba91 is adding desktop right-sidebar resizing via `--side-track`, `.col-side-resize`, and a `#side-collapse` click listener for `syncAria()`, and is not redesigning `#side-collapse`). (overlap card f545615d-cad7-4848-b7b8-cb5cf46c6e44) | Both collapse controls should match, and we can keep the collapse design compatible with the right-sidebar resize handle and `--side-track`. | user |

## Spec

*(To be filled as mockups and decisions settle.)*

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

*(Not yet reviewed.)*

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-02: Confirmed IDEA.md (mode: thorough), created PLAN.md, started designer for three sidebar collapse options, messaged `wc-593edb26ba91-lead` about right-sidebar overlap, and asked Collin about overlap with `e082234c5c05`.
- 2026-12-02: `wc-593edb26ba91-lead` replied that its fix is verified and running its pre-push full suite; it adds `--side-track` on `.shell`, `.col-side-resize` inside `.col-side` (hidden by `.side-collapsed`), and hooks `#side-collapse` click for `syncAria()`. Ensure our Spec stays compatible with `--side-track`, `.col-side-resize`, and `#side-collapse`.
