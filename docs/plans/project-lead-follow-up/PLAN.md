---
slug: project-lead-follow-up
status: planning
created: 2026-12-04
---

# Project lead follow-up

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

### Q1. Agree the mockups

Review the current Threads, project lead page, pop-up and Settings designs at phone and desktop sizes. The draft uses the app's shared styles and the dedicated Assistant and project leads Settings category.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan this follow-up in Thorough mode. | Collin chose to plan the full follow-up here. | user |
| 2 | Confirm the scope in IDEA.md. | Collin confirmed the draft. | user |
| 3 | Verify the existing pop-up backlog with a reload regression check (D2). | The pop-up already reads pending user messages from the stored queue. | defaulted |
| 4 | Draft mockups using the shared row title, Archived alignment, composer, keyboard focus, preview and link styles (D4–D6, D8–D9). | Consistent controls and clear keyboard and link affordances make the screens easier to use. | defaulted |
| 5 | Show the current Assistant and project leads Settings category in the mockups (D7). | The switch now lives with the Personal assistant switch in a dedicated category. Check the heading and switch together at both agreed sizes. | defaulted |

## Spec

The [current map](MAP.md) gives the sources and test ownership for all items from the [parent plan](../project-lead/PLAN.md#deferred).

- **D1. Attribution.** Other threads show “From your project lead” on queued and delivered messages and button presses sent by a project lead. Carry the source through thread changes, transcript rendering and the queue. The existing “From your assistant” label still identifies personal assistant actions and historical records that only carry that source. Preserve card dispatch, user-instruction handling and any existing restrictions on queued agent turns.
- **D2. Pop-up backlog.** Cover an accepted user message that remains queued across a pop-up reload. The pop-up shows a single copy of the message while queued and as it moves into delivered chat.
- **D3. Recovery after a crash.** If a user message is still queued on a project lead after the app discovers it died, make one automatic replacement attempt and deliver queued messages in order using the normal restart path. Coordinate this with ordinary message sends and manual Restart. An unsuccessful attempt leaves the queued messages available and a visible failure in the thread and pop-up after refresh. Further background polls or a hub restart do not retry the same unattended recovery. A new user message or explicit Restart can try again.
- **D10–D11. References to other projects.** Identify pull request links by repo and number. Cover bare links, trailing slash, Files and comment links, including Markdown forms. Match project paths on boundaries so a reference to another project's path is filtered even when its path prefixes the current project's name. Keep references to the current project and unrelated longer names intact. Preserve the filter's cooperative yielding for large reads.
- **D4–D9. Mockup reconciliation.** The draft screens show the shared title and Archived styles (D4), composer (D5), pop-up link and focus styles (D6), current dedicated Settings heading and switch (D7), desktop preview (D8), and reply links (D9). Confirm the revised mockups before review.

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
| D2 | Existing | `viewer/pages/assistant-popup.js:115–118,232–251` renders stored queued messages. | High |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
