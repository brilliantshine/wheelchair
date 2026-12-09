---
slug: mockup-replies
status: planning
created: 2026-12-09
---

# Mockup replies and comparison groups

**Idea:** `IDEA.md`

## Open Questions

None.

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
| 5 | Use a screen-name list with one large preview, superseding Decision 3 | Collin chose the list after comparing how long and similar names read on phone and desktop. | user |
| 6 | Approve gallery version `gv-bbfe8ee5-871e-4fb0-a2f8-f7721d9f979f` and all ten files listed under Mockups | The user approved the phone and desktop design set. | user |

## Spec

- Each designer update appears in conversation order as one compact reply group containing only the screens relevant to the change. A phone-only change can leave desktop out of that reply.
- A group with several screens shows one large preview and a compact list of screen names, alongside the preview on desktop and beneath it on phone. Show readable names and use device or state labels to distinguish look-alike names. Keep the selected row clear and preserve the current preview and chat position while browsing the list. A single-screen group shows its preview and relevant actions.
- The thread header's Mockups button opens the full current design set over the thread. It includes earlier screens still in the current design. Closing the view returns you to the same place in chat.
- Final mockup approval shows one group of selected designs and can reuse the exact images from earlier replies.
- Built versus mockup comparisons appear in compact groups during build and verification.
- Older shared mockups and their comments remain reachable.

### Mockups

| Screen or state | File | Size |
|-----------------|------|------|
| Phone-only reply on phone | `artifacts/mockup-reply-phone-v3.html` | 390 × 844 |
| Phone-only reply on desktop | `artifacts/mockup-reply-desktop-v3.html` | 1440 × 900 |
| Current design overlay on phone | `artifacts/mockup-view-phone-v3.html` | 390 × 844 |
| Current design overlay on desktop | `artifacts/mockup-view-desktop-v3.html` | 1440 × 900 |
| Selected mockups for approval on phone | `artifacts/mockup-approval-phone-v3.html` | 390 × 844 |
| Selected mockups for approval on desktop | `artifacts/mockup-approval-desktop-v3.html` | 1440 × 900 |
| Grouped build comparison on phone | `artifacts/mockup-compare-phone-v3.html` | 390 × 844 |
| Grouped build comparison on desktop | `artifacts/mockup-compare-desktop-v3.html` | 1440 × 900 |
| Twelve-screen reply on phone | `artifacts/mockup-labels-list-phone.html` | 390 × 844 |
| Twelve-screen reply on desktop | `artifacts/mockup-labels-list-desktop.html` | 1440 × 900 |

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
