---
slug: mobile-thread-controls
status: verifying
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
| 5 | Keep a direct Search icon where no thread actions menu exists, preserve the muted zero count, and scope Search Escape to the Search panel. Use the approved launcher artwork within a 44-pixel hit area. | Preserve existing access on special threads and avoid losing the current search when dismissing another surface. | review-round-1 |

### Approved screens for Decision 4

| Card | Path | Title | Width | Height |
|------|------|-------|-------|--------|
| `db885675-315a-4d76-a7fe-6fd0aacad177` | `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390.html` | Search in menu · 390 | 390 | 844 |
| `4b5f3495-7fcb-4800-81f5-af642d731165` | `docs/plans/mobile-thread-controls/artifacts/mockup-menu-320.html` | Search in menu · 320 | 320 | 844 |
| `ad15f749-8fe7-45a6-893b-8ba364c20cc0` | `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390-open.html` | Search in menu · open | 390 | 844 |

## Spec

### Mobile Assistant launcher

At widths below 900 CSS pixels, place the single Assistant/project lead launcher in the shared sticky app bar on the pages that already offer it. Put the icon-only button immediately after Needs you. Preserve the current available-conversation rules, selected conversation, switcher, per-conversation unread dot, and name and unread state in the accessible label. Keep the existing muted, clickable Needs you link at zero. The launcher stays to its right. The approved 40-pixel drawn circles can sit within larger hit areas. Give the launcher a tap target at least 44 × 44 CSS pixels. The launcher and count must remain distinct and independently tappable.

Keep the navigation on one row at 390 CSS pixels with the counts shown in the mockup. At 320 CSS pixels use the approved two-row arrangement, and let real navigation contents determine when the row needs more room. Preserve visible and reachable navigation with multi-digit counts, without horizontal page overflow or clipped labels. Recompute the sticky thread-header offset when the app bar height changes, including after late launcher availability, count updates, viewport changes and orientation. Keep the conversation sheet above the sticky headers, focus it when opened, and return focus to the visible launcher on dismissal when available. On resizing across the breakpoint, never show two launchers or reset the chosen conversation or open popup. At 900 CSS pixels and above, preserve the existing desktop launcher and panel.

### Mobile thread Search

Below 900 CSS pixels, expose **Search this thread** as a clearly labeled action near the top of the existing thread header’s `…` menu where the current opener is available. On searchable threads without an actions menu, including Assistant and project lead threads, show an icon button labeled **Search this thread** in the header instead. Reuse the magnifying glass in the header comparison screen `artifacts/mockup-header-390.html` for that button. Keep the correct opener available across header redraws. Selecting Search closes the actions menu if open, scrolls the existing search panel into view and focuses its input. Preserve the existing query, results, stale-result retry, result jump and cancellation behavior. The close button and Escape within the focused Search panel close Search and restore focus without scrolling. Restore focus to the current actions toggle for a menu launch, or the current header Search icon for a direct launch. A foreground Assistant sheet, Files, Mockups, aside or actions menu retains its existing Escape handling. Dismissing that surface leaves the background Search input, results and request state intact. If a pending result jump finishes while a foreground surface is open, do not install a new chat view, scroll or move focus behind it. Leave the result available to select again after dismissing that surface and use the existing retry behavior if it has gone stale. At desktop widths keep the existing opener and restore focus to it when closing Search.

Avoid leaving a hidden duplicate in the tab order. Across the mobile/desktop breakpoint, leave any open search and its current input or results intact and make focus return to the opener appropriate to the current layout. Keep latest-message and decision jumps near the composer and independently usable. Remove the mobile padding and position workarounds dedicated to the old floating launcher only where the relocated launcher makes them obsolete. Existing search and conversation endpoints and data stay as they are.

### How Search opens and closes

```mermaid
flowchart TD
  A{Which thread layout is visible?}
  A -->|Mobile with actions menu| B[Open the menu and select Search]
  A -->|Mobile without actions menu| C[Tap Search in the thread header]
  A -->|Desktop| D[Use the existing Search button]
  B --> E[Focus the Search input]
  C --> E
  D --> E
  E --> F[Select a result to go to its message]
  E --> G[Close Search and return focus to its current control]
```

### Mockups

| Path | Screen/state | Size |
|------|--------------|------|
| `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390.html` | Search in menu · 390 | 390 × 844 |
| `docs/plans/mobile-thread-controls/artifacts/mockup-menu-320.html` | Search in menu · 320 | 320 × 844 |
| `docs/plans/mobile-thread-controls/artifacts/mockup-menu-390-open.html` | Search in menu · open | 390 × 844 |

### Verification and guide

- Update the behavior checks in the existing Assistant popup, thread search and thread header menu browser specs. Cover 320 and 390 pixels with Needs you visible, a zero-count case, no covered content or horizontal overflow, selected-conversation unread behavior, desktop and breakpoint transitions, Search keyboard focus after polling and close (including special threads), Escape with the menu open while focus remains in Search, and a result jump that finishes behind the Assistant sheet, and reaching a result away from the current chat window. Keep touch, scroll and placement checks in the Firefox allowlist as applicable.
- Validate the mobile launcher and shared navigation with `npm --prefix viewer run test:browser -- app-assistant-popup.spec.js app-ui.spec.js`.
- Validate mobile Search, menu behavior and the existing jumps with `npm --prefix viewer run test:browser -- app-thread-search.spec.js app-thread-header-menu.spec.js app-threads.spec.js`.
- Check Mockups Escape and focus behavior with `npm --prefix viewer run test:browser -- app-mockups.spec.js`.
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

### Round 2 — 2026-12-13
**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `700129117`. **Outcome:** clean.

**Changed since Round 1 (`00ffbd8e6`):** Search has a header icon where an actions menu does not exist. Search Escape applies only to the focused Search panel and yields to foreground surfaces. The plan preserves the muted zero count and defines separate launcher artwork and hit area.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Minor | Special-thread Search icon artwork is unspecified. | upheld | Reuse the magnifying glass from the comparison screen. |
| Mechanics | Minor | A result jump can finish and steal focus behind the Assistant sheet (`thread.js:355,401`). | upheld | Keep the visible surface in control of focus and leave the result available for another tap. |
| Mechanics | Minor | An Escape test with menu focus can miss Search's key handler. | upheld | Exercise the path with focus still in Search. |
| Mechanics | Minor | Focused coverage omits the Mockups Escape check from the picker. | upheld | Add the focused Mockups spec. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Mobile launcher and responsive shared app bar (tricky) | nav.js, app.css, assistant-popup.{js,css}, app-assistant-popup.spec.js, app-ui.spec.js, report T1 | Standard / gpt-6.1-terra (high) | wc-beeda0c195b9-worker-3 | Assistant popup and app UI browser specs | done |
| T2 | Mobile Search, foreground surfaces, and thread jumps (tricky) | thread.{html,js,css}, app-thread-search.spec.js, app-thread-header-menu.spec.js, app-threads.spec.js, report T2 | Standard / gpt-6.1-terra (high) | wc-beeda0c195b9-worker-5 | Thread Search, header menu, threads, and Mockups browser specs | done |
| T3 | Mobile guide, source references, and viewer router (tricky) | docs/guide source references, three named guide files, viewer/AGENTS.md, report T3 | Standard / gpt-6.1-terra | wc-beeda0c195b9-worker-4 | Check guide links and each affected source reference | done |
| T4 | Update stale phone launcher geometry and padding checks (tricky) | app-assistant-phone.spec.js, report T4 | Standard / gpt-6.1-terra | wc-beeda0c195b9-worker-7 | Assistant phone browser spec | done |
| T5 | Preserve navigation dimensions when launcher is unavailable (tricky) | app.css, nav.js, report T5 | Standard / gpt-6.1-terra | wc-beeda0c195b9-worker-6 | Picture zoom, Assistant popup and app UI browser specs | done |

## Log

- Ready check: hub and machine reachable, all planning sessions stopped, Codex and Claude installed and signed in, and Codex preflight passed. The approval rechecks machine compatibility and readiness when pressed.
- 2026-12-13 — T1 attempt 1 stopped at the twice-failed browser gate. Its report at 2ccb04566 records a Firefox desktop geometry failure and a late-availability fixture that waited 15 seconds on a 30-second poll. The diff also nested the desktop button within the sticky nav stacking context. The second brief preserves the working mobile controls, fixes the clock and layout assertions, and retains the desktop mount. Escalation: Standard / high effort.
- 2026-12-13 — T2 attempt 1 passed 486 Search, menu and thread tests before an Escape safeguard. The Mockups gate was interrupted after failures in existing desktop and legacy cases. Its committed report at 3485601bf identifies an unfinished stale-result race through the general navigation poll. The second brief requires a race-specific test, a final focused rerun and same-test baseline diagnosis for Mockups. Escalation: Standard / high effort.
- 2026-12-13 — Choice: T1, nav.js: measure rendered links, gap, padding and brand margin, and observe count and hidden-state changes.
- 2026-12-13 — Choice: T1, app.css: use a 34px logo and 40px segmented links, expanding the segment across the wrapped row.
- 2026-12-13 — Choice: T1, assistant-popup.css: draw the 40px icon inside the 44px hit area, with the sheet using the same below-900px media range.
- 2026-12-13 — Choice: T1, browser tests: route explicit nav counts, seed a link in an assistant reply, and wait for visible controls before geometry measurements.
- 2026-12-13 — T1 accepted (band: self): worker runs ended without a summary. From committed 932ad001f I reran the exact Assistant popup and app UI command, which returned 148 passed across Chromium and Firefox in 5.8 minutes. The 320px and 390px captures confirm the layout. The blocked worker report had no eligible comparison receipt. Captures were retained, and paired integrated captures are part of verification.
- 2026-12-13 — Choice: T2, thread.css: use a 224px menu width where Search is present, retaining the existing popover position and height bounds.
- 2026-12-13 — Choice: T2, thread.js: share the magnifying-glass markup and route a changed compact-row revision through the existing retry feedback.
- 2026-12-13 — Choice: T2, browser tests: hold real compact responses with current and mismatched revisions, observe focus options on close, and use a replaced header heading as the poll redraw signal.
- 2026-12-13 — T2 accepted (band: self): verified the reviewed source matches commit e732d6d69 and reran it with T1. The Search, menu and threads suites completed with 488 passing, and Mockups reported 224 passing before the shell wrapper was interrupted. The worker’s exact commands both exited 0. A clean-wrapper Mockups rerun is underway before verification. The worker capture is retained while its private comparison cohort notice is pending.
- 2026-12-13 — Choice: T3, guide index: add a pointer to the selected-conversation unread dot alongside the mobile Search and launcher entries.
- 2026-12-13 — T3 accepted (band: self): reran the source map and guide-anchor checks against integrated revision 09f134e8d. All 196 unchanged endpoints and all three guide anchors passed. Manually verified the revised Search and launcher source references. The report has no screen evidence.
- 2026-12-13 — Integrated Mockups rerun exited 0 with 224 passing. Both closed phone captures and the open menu match the approved placement. The focused name-guard test reports the same settings assertion on the feature and the comparison commit. Starting full verification.
- 2026-12-13 — Independent verifier passed at b1f5a2daf. The full run found two launcher-related gaps, stale floating-control assertions and a picture viewport height regression when the launcher is unavailable. REMEDIATION-1.md records the exact test outputs and comparison.
- 2026-12-13 — Choice: T4, browser assertions: use center-point hit ownership for the latest visible message and composer instead of comparing every transcript rectangle with the sticky nav.
- 2026-12-13 — T4 accepted (band: self): the worker’s exact browser command passed 10 tests. My rerun of the same spec with both repairs in place passed 10 tests, and the T4 patch matches the reviewed worker commit. The report includes a mutation check that restored mobile padding and failed the new assertions in both browsers.
- 2026-12-13 — Choice: T5, navigation layout: measure the segment with flex shrinking disabled and keep the compact styles while the mounted launcher is hidden by its conversation sheet.
- 2026-12-13 — T5 accepted (band: self): the worker captured both launcher widths and passed both exact commands. My integrated snapshot matches the worker patch and passed 91 picture tests with one skipped and 148 Assistant popup and app UI tests.
- 2026-12-13 — Verification round 2 passed at 779cd3807 after the phone test and viewport repairs. Repository full run finished at the same commit. The machine suite’s sole assertion reproduced exactly at the comparison commit. No rare paths were accepted.
