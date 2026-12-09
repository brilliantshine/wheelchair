---
slug: mockup-replies
status: planning
created: 2026-12-09
---

# Mockup replies and comparison groups

**Idea:** `IDEA.md`

## Open Questions

### How should people switch screens inside a mockup group?

- **Context:** The options mockup shows a thumbnail strip, a previous/next stepper, and side-by-side previews with a stacked layout on phones.
- **Recommendation:** Use the thumbnail strip with one large preview. People can see the available screens and jump directly to one while keeping the group compact.

### Agree the mockups

Review the grouped chat replies, the current design overlay, final mockup approval, and grouped build comparisons on phone and desktop.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | The current gallery has one timeline row | Preserve old links and comment anchors when timeline entries gain stable group identities | | |
| 2 | Handoffs carry gallery members today | Decide what grouped entries and their references need to retain across handoff | | |
| 3 | The revised mockups show a second Mockups button in the reply | Check the layout with a single header entry point and no note listing unchanged screens when the next mockups are prepared | | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan in Thorough mode | The user selected Thorough | user |
| 2 | Keep the Mockups button and open the full current design over the thread | A reply can show only the screens that changed. The button gives people access to the full set from wherever they are in chat. | user |

## Spec

- Each designer update appears in conversation order as one compact reply group containing only the screens relevant to the change. A phone-only change can leave desktop out of that reply.
- The thread header's Mockups button opens the full current design set over the thread. It includes earlier screens still in the current design. Closing the view returns you to the same place in chat.
- Final mockup approval shows one group of selected designs and can reuse the exact images from earlier replies.
- Built versus mockup comparisons appear in compact groups during build and verification.
- Older shared mockups and their comments remain reachable.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
