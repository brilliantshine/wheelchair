---
slug: thread-header-menu
status: planning
created: 2026-12-01
---

# Less cramped thread header

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q3: Agree the mockups
- **Context:** Designer is updating the phone (`390×844`) mockups to remove the count from the `Files` button (`Files`, no `(N)`) and add a mockup of the scrollable `Files` popup/sheet opening over the chat from any scroll position.
- **Options:** Approve or request revisions until agreed.
- **Recommendation:** Agree mockups before entering review.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Action menu opens as a floating popover anchored to the header menu button (not pushing chat down), closing on Escape, outside click, or navigation links, and staying open for in-menu Verification changes and Archive/Export confirmations. | Keeps `--head-h` and chat scroll position stable while interacting with the menu, and keeps destructive confirmations safe and in-place. | defaulted |
| 2 | Menu open state, active confirmations, and keyboard focus survive the 2-second poll redraws. | Currently `renderHead()` rebuilds `#head` on signature changes; without state/focus preservation the menu would flicker or close mid-use. | defaulted |
| 3 | Special threads (assistant, project lead) that have no thread actions do not render an empty menu button. | Avoids a dead control on threads without actions. | defaulted |
| 4 | Apply the header action menu only on phones / narrow screens (`< 900px`); keep the separate inline action buttons unchanged on desktop (`>= 900px`). | Collin prefers keeping desktop's one-click inline buttons where there is room and reclaiming space specifically on narrow screens. | user |
| 5 | On phones (`< 900px`), move all 5 action controls (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`) into the header menu (with an amber dot on the menu button when Verification is `Quick` or `Skip`), and move the phone `Files` button into the header row beside the menu button. | Reclaims both the two extra button rows and the separate Files row below the header. | user |
| 6 | Phone `Files` button shows just `Files` (no count) and opens a scrollable overlay sheet/popup (similar to the assistant popup) visible at any scroll position instead of expanding inline at the top of the chat; opening `Files` closes the action menu and vice versa. | Collin doesn't need the count and wants to view files from anywhere in the thread without scrolling back to the top. | user |

## Spec

### Viewport scope
- **Narrow screens (`max-width: 899px`)**: All 5 thread action controls (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`) live inside a floating popover menu opened from a menu button in `#head`. When files or the phone "Your copy" panel exist, a `Files` button (no count) sits in `#head` beside the menu button and opens a scrollable overlay sheet/popup (like the assistant popup) over the viewport at any scroll position.
- **Desktop (`min-width: 900px`)**: Existing inline header action buttons (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`) remain directly visible in `#head` with no menu button, and the right sidebar shows Files as before.
- Resizing across the `900px` boundary closes any open phone menu or phone Files sheet cleanly and leaves all controls working in the active layout.

*Remaining sections (mockups, header contents, menu anatomy, files sheet, state/focus preservation, sticky offsets, tests) will be finalized once mockups are agreed.*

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

- 2026-12-01: Created `PLAN.md` from `MAP.md` and confirmed `IDEA.md`. No overlapping active threads found via `session leads`. Started designer (`design-1`) and posted Q1.
