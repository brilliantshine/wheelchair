---
slug: mockup-replies
status: planning
created: 2026-12-09
---

# Mockup replies and comparison groups

**Idea:** `IDEA.md`

## Open Questions

### How should the screen names appear in a group?

- **Context:** Small previews can look alike, and long names can be hard to read in a thumbnail strip. Phone and desktop mockups show the same 12 screens in two treatments.
- **Options:** A horizontal strip with names up front, or a compact list of names alongside the selected preview on desktop and beneath it on phone.
- **Recommendation:** Use the name list. Full titles and a short device or state label distinguish similar screens before selection.

### Agree the mockups

Review the grouped chat replies, the current design overlay, final mockup approval, and grouped build comparisons on phone and desktop.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | The current gallery has one timeline row | Preserve old links and comment anchors when timeline entries gain stable group identities | | |
| 2 | Handoffs carry gallery members today | Decide what grouped entries and their references need to retain across handoff | | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan in Thorough mode | The user selected Thorough | user |
| 2 | Keep the Mockups button and open the full current design over the thread | A reply can show only the screens that changed. The button gives people access to the full set from wherever they are in chat. | user |
| 3 | Use a thumbnail strip with one large preview | After seeing 12-screen examples, the user chose a strip with direct selection and horizontal overflow. | user |
| 4 | Use one Mockups button in the header | The revised replies retain the header entry point and show just the updated screen and its actions. | defaulted |

## Spec

- Each designer update appears in conversation order as one compact reply group containing only the screens relevant to the change. A phone-only change can leave desktop out of that reply.
- A group with several screens shows one large preview and a labeled thumbnail strip. A large set scrolls horizontally inside the group with an indication that more screens are available. Browsing thumbnails preserves the current preview until a different screen is selected and keeps the chat in place. A single-screen group shows its preview and relevant actions.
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
