---
slug: mobile-thread-controls
status: ready-for-review
created: 2026-12-13
---

# Less intrusive mobile thread buttons

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use thorough planning. | Compare and check the mobile redesign in one pass. | user |
| 2 | Confirm the mobile redesign scope and compare both Search placements. | Make Search accessible and keep controls clear of the conversation. | user |
| 3 | Put Search this thread in the existing thread actions menu on mobile. | Collin chose the menu layout after comparing both placements. | user |

| 4 | Approve the three menu-layout mockups in question `4c584188-efb9-4877-a377-6cceec7d077d`, group `ga-767b1a1a-11ce-4026-a3df-b9fff25b88ad`. | These screens show the chosen layout at both widths and Search in the open menu. | user |

### Approved screens for Decision 4

| Card | Path | Title | Width | Height |
|------|------|-------|-------|--------|
| `db885675-315a-4d76-a7fe-6fd0aacad177` | `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390.html` | Search in menu · 390 | 390 | 844 |
| `4b5f3495-7fcb-4800-81f5-af642d731165` | `docs/plans/mobile-thread-controls/artifacts/mockup-menu-320.html` | Search in menu · 320 | 320 | 844 |
| `ad15f749-8fe7-45a6-893b-8ba364c20cc0` | `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390-open.html` | Search in menu · open | 390 | 844 |

## Spec

### Mobile Assistant launcher

At widths below 900 CSS pixels, place the single Assistant/project lead launcher in the shared sticky app bar on the pages that already offer it. Put the icon-only button immediately after Needs you. Preserve the current available-conversation rules, selected conversation, switcher, per-conversation unread dot, and name and unread state in the accessible label. When the Needs you count is zero and its button is hidden, the launcher still has a stable place at the end of the navigation. Use a tap target at least 44 × 44 CSS pixels. The launcher and count must remain distinct and independently tappable.

Keep the navigation on one row at 390 CSS pixels with the counts shown in the mockup. At 320 CSS pixels use the approved two-row arrangement, and let real navigation contents determine when the row needs more room. Preserve visible and reachable navigation with multi-digit counts, without horizontal page overflow or clipped labels. Recompute the sticky thread-header offset when the app bar height changes, including after late launcher availability, count updates, viewport changes and orientation. Keep the conversation sheet above the sticky headers, focus it when opened, and return focus to the visible launcher on dismissal when available. On resizing across the breakpoint, never show two launchers or reset the chosen conversation or open popup. At 900 CSS pixels and above, preserve the existing desktop launcher and panel.

### Mobile thread Search

Below 900 CSS pixels, expose **Search this thread** as a clearly labeled action near the top of the existing thread header’s `…` menu everywhere the current opener is available, including special and archived threads that have searchable history. Keep the menu action available across header redraws. Selecting it closes the menu, scrolls the existing search panel into view and focuses its input. Preserve the existing query, results, stale-result retry, result jump and cancellation behavior. Closing Search or pressing Escape returns focus to the current thread actions button without jumping the conversation. At desktop widths keep the existing opener and restore focus to it when closing Search.

Avoid leaving a hidden duplicate in the tab order. Across the mobile/desktop breakpoint, leave any open search and its current input or results intact and make focus return to the opener appropriate to the current layout. Keep latest-message and decision jumps near the composer and independently usable. Remove the mobile padding and position workarounds dedicated to the old floating launcher only where the relocated launcher makes them obsolete. Existing search and conversation endpoints and data stay as they are.

### Mockups

| Path | Screen/state | Size |
|------|--------------|------|
| `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390.html` | Search in menu · 390 | 390 × 844 |
| `docs/plans/mobile-thread-controls/artifacts/mockup-menu-320.html` | Search in menu · 320 | 320 × 844 |
| `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390-open.html` | Search in menu · open | 390 × 844 |

### Verification and guide

- Update the behavior checks in the existing Assistant popup, thread search and thread header menu browser specs. Cover 320 and 390 pixels with Needs you visible, a zero-count case, no covered content or horizontal overflow, selected-conversation unread behavior, desktop and breakpoint transitions, Search keyboard focus after polling and close, and reaching a result away from the current chat window. Keep touch, scroll and placement checks in the Firefox allowlist as applicable.
- Validate the mobile launcher and shared navigation with `npm --prefix viewer run test:browser -- app-assistant-popup.spec.js app-ui.spec.js`.
- Validate mobile Search, menu behavior and the existing jumps with `npm --prefix viewer run test:browser -- app-thread-search.spec.js app-thread-header-menu.spec.js app-threads.spec.js`.
- Update `docs/guide/threads.md`, `docs/guide/assistant-and-project-lead.md` and the guide index for the mobile paths. Keep their source references current and adjust the viewer router if ownership changes.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-13
**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `00ffbd8e69b7`. **Outcome:** unclean.

**Changed since a previous round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Major | Assistant/project lead threads have no actions menu (`thread.js:1255`). | upheld | Use a header Search icon on threads without an actions menu. |
| Intent | Minor | The mockup circles are drawn at 40 px. | upheld | Keep the drawn circles and expand the hit area. |
| Mechanics | Major | Escape could close Search from behind an open overlay (`thread.js:102–105,1691–1714`). | upheld | Scope Search Escape to its own focused controls without a foreground overlay. |
| Mechanics | Minor | The special-thread header hides the menu trigger (`thread.js:1255`). | upheld | Same gap as the intent finding. The header Search icon preserves a direct opener and close-focus target. |
| Mechanics | Minor | The existing Needs you link stays visible at zero (`nav.js:162–185`). | upheld | Keep the muted zero link and place the bubble to its right. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|--------|

## Log
