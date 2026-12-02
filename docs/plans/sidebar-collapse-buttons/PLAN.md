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

### Q2: Overlap with e082234c5c05 (better threads sidebar. collapsible projects, search bar…): Both threads touch `viewer/pages/thread.html` and `.col-list` on the thread page; that thread is adding a search/sort toolbar below `.list-head` and leaving `#list-collapse` and `.list-head` untouched.
- **Context:** Thread `e082234c5c05` is currently in planning and plans to leave `#list-collapse` and `.list-head` untouched while adding controls below `.list-head`.
- **Options:** Keep the plan as it is; or leave the left thread list collapse button out of this plan.
- **Recommendation:** Keep the plan as it is — their toolbar sits below `.list-head`, so both changes fit together cleanly.

### Q3: Overlap with 593edb26ba91 (Resizable right sidebar on desktop): Both threads touch `.col-side` and the desktop right-sidebar grid tracks on the thread page; that thread is currently verifying a small fix to make the right sidebar resizable.
- **Context:** Messaged `wc-593edb26ba91-lead` to learn what files, CSS variables, and resize-handle elements it touches so our right-sidebar collapse design works cleanly with it.
- **Options:** Keep the plan as it is; or leave the right files panel collapse button out of this plan.
- **Recommendation:** Waiting for their reply and Q2 to settle before asking Collin.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|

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
