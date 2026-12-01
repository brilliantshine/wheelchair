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

### Q1: Should the header action menu replace the separate buttons everywhere, or only on narrow/phone screens?
- **Context:** On phones (`< 900px`), the 5 header action controls wrap onto two extra rows. On desktop (`>= 900px`), they sit beside the title on one row when wide, though they can still wrap on medium desktop widths when both sidebars are open.
- **Options:**
  - Both phone and desktop (one consistent compact header everywhere)
  - Phone / narrow screens only (`< 900px`; keep desktop buttons visible inline)
- **Recommendation:** Both phone and desktop — keeps the header compact even on medium desktop screens with sidebars open, and keeps one consistent layout.

### Q2: What should move into the menu vs. stay visible in the header?
- **Context:** Today the header holds: title, live lead chip (`Victoria`), status/package/PR badges, mono details line (`project / branch · lead · provider`), and 5 action controls (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`). On phones, `Files (N)` also sits in its own row right below the header when files exist.
- **Options:**
  - Move all 5 action controls into the menu, keep title + lead chip + details line + PR/status badges visible (with a small indicator on the menu button when Verification is Quick or Skip)
  - Same, plus tuck the phone `Files (N)` button into the header row beside the menu button so it doesn't add another row below the header
  - Keep `Archive` or `Verification` outside the menu and move only the rest
- **Recommendation:** Move all 5 action controls into the menu, and tuck the phone `Files (N)` button into the header row beside the menu button so phones reclaim both the extra action rows and the separate Files row.

### Q3: Agree the mockups
- **Context:** Designer is generating phone (`390×844`) and desktop (`1280×800`) mockups showing the compact header and open action menu.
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

## Spec

*In progress — being filled in as open questions and mockups are settled.*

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
