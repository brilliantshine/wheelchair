---
slug: projects-agents-sidebars
status: verifying
created: 2026-12-05
---

# Collapsible sidebars on Projects and Agents

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Match the desktop Threads hide and show controls on Projects and Agents. | Confirmed in the idea. | user |
| 2 | Use Thorough mode. | Covers verification of access to hidden panels and existing layouts. | user |
| 3 | Use the existing Threads edge tab as the visual reference and skip new mockups. | The feature repeats an existing control on the same kinds of pane edges. | defaulted |
| 4 | Keep a selected package item's details available when the pane reopens after a poll. | A normal refresh can occur while the pane is hidden. | review-round-1 |

## Spec

### 1. Add the Threads edge tabs

- At 900 CSS pixels and wider, give the Projects and Machines sidebar and the Agents lead list and details panel an independent hide/show button. Use the Threads chevron tab from `viewer/pages/thread.html` and `viewer/pages/thread.css` as the visual reference. Reveal the tab on divider hover and keyboard focus. Match Threads for touch on a wide screen, including no-hover devices, and reduced motion. When a pane is hidden, move its tab to the outer edge of the same side. Match each open tab to the actual divider position, including if the page has a scrollbar. Use complementary media conditions for desktop (at least 900px) and narrow (less than 900px) layout, tabs and Agents layout checks, including fractional CSS widths.
- Keep each button outside the pane it controls, available to Tab and activatable with Enter or Space. Provide a visible focus indicator, a current Show/Hide accessible label and tooltip naming the pane, and accurate `aria-expanded` and `aria-controls`. The hidden pane leaves the layout and focus order.
- All three panes start open on a fresh browser. Save each setting independently in browser local storage with keys separate from Threads. Restore it after reload and navigation. If storage is unavailable, toggling still works for the current visit. Narrow layouts ignore the preferences without replacing them.
- Share the generic tab styling and reveal behavior where it fits. Keep Threads' existing layout, switches, saved preferences and resize behavior. Sidebar resizing is outside this change.

### 2. Apply collapse to Projects and Agents

- On Projects, the whole Projects and Machines sidebar closes and the main view expands into its space. Preserve the selected project or All projects, the selected Work, Board or Settings tab, and the URL. Let the existing stage overflow handling react to the changed width. Below 900px, preserve both the stacked sidebar at intermediate widths and the phone project selector at the narrowest widths.
- On Agents, either or both panes can close and the tree gets the freed space. Keep the lead, agent, Internal or package item selection and selected details through a toggle. With the details pane closed, clicking a node updates the details that appear when reopened. Preserve a selected package item across polling of the same lead, using the current item data when it still exists. Selecting a package item replaces any previous agent or Internal selection, including any stale URL parameter. Clear package selection when the lead changes, the item disappears or the user selects a different node. On narrow screens keep the lead tree reachable when a package item is selected, including if the viewport was narrowed after selecting a package item on the default lead at /app/agents with no lead query parameter. Do not re-render the page just to toggle a pane. Keep toggle buttons and preferences outside the DOM replaced during polling so a refresh of an existing tree retains toggle focus and current visibility.
- If there is no lead tree yet, show the existing lead list and empty state as applicable, including the Archived packages section. Hide both toggles until a tree is available, then reapply the saved settings. This keeps the only way to select an archived package visible without changing the saved lead-list setting.
- Let tree sizing and question paths respond to the new width. When crossing the desktop breakpoint, update tree controls and zoom styling immediately in both directions without waiting for the next poll. Keep the terminal open when toggling panes. On desktop, the docked terminal starts at the tree's left edge when the lead list is open and at the viewport's left edge when it is closed. Keep the Agents tabs reachable above a docked terminal with no overlap with terminal controls. Bound the displayed docked height to available space so the tabs and terminal controls fit, including a restored tall height and after changing viewport height. Retain the saved preference when the displayed height shrinks with the viewport. In full screen, hide the tabs and restore them on exit. Retain phone terminal behavior. Below 900px, keep the existing Leads, tree and details navigation.

### 3. Update the user guide and verify

- Document where the tabs are and how to restore hidden panes in `docs/guide/projects-and-tools.md` and `docs/guide/agents-and-models.md`. Update `docs/guide/README.md` and source references affected by any line shifts.
- Extend the existing Projects and Agents Playwright coverage. Exercise pointer hover at a divider and at an outer edge, keyboard activation and focus, both panes closed on Agents, state independence and reload, preserved selections, refresh with a focused Agent toggle, the no-tree/archived-only case, terminal alignment, narrow navigation with saved desktop preferences, a wide touch-only viewport, and reduced motion. Include a package-item selection made with the pane closed, then poll and reopen to confirm its current details. Verify both tabs and terminal controls remain reachable after dragging the terminal tall, after shortening the viewport, and after restoring a tall saved height in a shorter viewport. Verify that the tree is reachable after choosing an agent, choosing a package item, narrowing the viewport and polling. Check at 900px, at a fractional CSS viewport width between 899px and 900px, and on each side of the relevant existing responsive transitions. For the fractional check, verify from an environment that can represent the width or audit the complementary media conditions if the automation rounds the viewport. Before the next poll, check the tree and its controls across the breakpoint in both directions and narrow the default package lead with a package item selected and no initial lead query parameter. Use both Chromium and Firefox for the new regressions through the existing spec list. Put the package regression in an already listed spec or add its spec to the Firefox list. Keep the existing Threads collapse tests passing.
- Run `node --test machine/test/name-guard.test.js`.
- Run `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/app-threads.spec.js viewer/test/app-views.spec.js viewer/test/app-agents-decks.spec.js viewer/test/app-packages.spec.js viewer/test/app-assistant-popup.spec.js`.

```mermaid
flowchart TD
  A[Open Projects or Agents] --> B{Screen at least 900px wide?}
  B -- No --> C[Use the existing narrow layout]
  B -- Yes --> D{Projects or an Agents tree available?}
  D -- No --> E[Show the lead list and any empty state]
  D -- Yes --> F[Restore saved panel visibility]
  F --> G[Reveal and activate a tab at the panel divider or outer edge]
  G --> H[Change one panel and save its setting]
```

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| At a desktop width with only 130–160 CSS px of height, the docked terminal toolbar can extend below the viewport. | An unusually short window leaves less space than the navigation, tabs and toolbar require in combination. Chromium and Firefox passed shrink and reload at 220px. | verification-2 |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** Intent (Gemini / gemini-4-neon) and mechanics (GPT / gpt-6.2-sol). Cross-family review.
**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A poll discards a DOM-only package item selection while details are hidden. | upheld | Spec 2 keeps package item selection across polls of the same lead. |
| Mechanics | Minor | A tall docked terminal can cover an edge tab. | upheld | Spec 2 keeps the controls above a tall docked terminal and hides them in full screen. |
| Mechanics | Minor | The listed coverage omitted wide touch and reduced motion. | upheld | Spec 3 exercises both. |
| Mechanics | Minor | The package fixture is in a spec excluded from Firefox. | upheld | Spec 3 requires Firefox coverage for the added regression. |
| Mechanics | Minor | Targeted validation omitted the existing Threads list collapse test. | upheld | Spec 3 adds `app-threads.spec.js`. |

### Round 2 — 2026-12-05

**Lanes:** Intent (Gemini / gemini-4-neon) and mechanics (GPT / gpt-6.2-sol). Cross-family review.

**Changed since Round 1:** Preserve package item selection across polling, keep both tabs reachable over a tall docked terminal, and extend coverage for touch, motion, package fixtures and existing Threads.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A retained package item can strand the user in phone details after selecting an agent. | upheld | Spec 2 makes selection exclusive and keeps the tree reachable on phone. Spec 3 covers the sequence. |
| Mechanics | Major | A saved tall terminal can cover both edge tabs and its own controls when restored in a shorter window. | upheld | Spec 2 bounds displayed dock height and Spec 3 verifies both restoration and shrinking the viewport. |
| Mechanics | Minor | A viewport between 899px and 900px can fall between layout conditions. | upheld | Spec 1 requires complementary conditions for layout, tabs and Agents script. |

### Round 3 — 2026-12-05

**Lanes:** Intent (Gemini / gemini-4-neon) and mechanics (GPT / gpt-6.2-sol). Cross-family review.

**Changed since Round 2:** Make package item selection exclusive and keep the tree reachable on narrow screens. Bound displayed terminal height on restore and viewport changes. Make the 900px breakpoint complementary.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Minor | Crossing the breakpoint can leave the tree zoom styling or controls stale until a poll. | upheld | Spec 2 applies the new mode immediately. Spec 3 checks both directions before polling. |
| Mechanics | Minor | A package item chosen on the default lead can lose its visible tree when the viewport narrows. | upheld | Spec 2 and 3 cover selection starting on the default lead without a lead query parameter. |
| Mechanics | Minor | Integer viewport checks can miss a fractional breakpoint gap. | upheld | Spec 3 checks the fractional condition and names the evidence needed if automation rounds widths. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | Build shared Threads-style edge tabs and the Projects sidebar (tricky) | app.css, thread.css, thread.js, nav.js or a dedicated shared helper and its script tags, projects.html, projects.js, views.css Projects rules, app-ui.spec.js | Standard / Gemini / gemini-4-hydrogen | wc-0fed5ee123a9-worker | Targeted app-ui and app-threads browser specs | done |
| T2 | Preserve package item selection and narrow tree navigation (tricky) | agents.js package selection and polling | Standard / Gemini / gemini-4-hydrogen | wc-0fed5ee123a9-worker-2 | Existing app-packages and app-views browser specs | done |
| T3 | Build Agents tabs, layout and terminal interactions (tricky) | agents.html, agents.js, views.css, shared nav.js cleanup, app-views.spec.js, app-packages.spec.js, firefox-specs.js | Standard / Gemini / gemini-4-hydrogen | wc-0fed5ee123a9-worker-3 | Targeted Agents and packages browser specs | done |
| T4 | Update guide and remap affected source references (tricky) | docs/guide/ | Standard / Gemini / gemini-4-hydrogen | wc-0fed5ee123a9-worker-4 | Source anchor and diff audit | done |
| T5 | Finish focused Agents browser assertions (tricky) | app-views.spec.js | Light / Gemini / gemini-4-hydrogen | wc-0fed5ee123a9-worker-5 | Agents sidebar cases in both browsers | done |
| T6 | Keep the dock toolbar reachable in short desktop windows (tricky) | Agents terminal in agents.js and views.css, terminal case in app-views.spec.js, affected guide source citations | Standard / Gemini / gemini-4-hydrogen | wc-0fed5ee123a9-worker-6 | Agents terminal and sidebar regressions in both engines | done |

## Log

- 2026-12-05 — Split the build into Projects and shared controls, Agents package state, Agents layout and regression coverage, and guide updates. T1 and T2 own disjoint files and can run together. T3 follows both.
- 2026-12-05 — T1 accepted (band: self). Reviewed the complete scoped diff and reran app-ui and app-threads in the worker worktree: 286 passed across Chromium and Firefox. Projects and shared styling are now implemented.
- 2026-12-05 — Choice: T1, shared tab helper: shared the touch reveal in nav.js and styling in app.css, keeping Threads-specific position and resize selectors in thread.css.
- 2026-12-05 — Choice: T1, Projects storage: use `wheelchair.projects.sideCollapsed`.
- 2026-12-05 — Choice: T1, Projects positioning: the divider at 240px lies inside a 12px hover strip with the tab 4px into the main view.
- 2026-12-05 — Choice: T1, media queries: use `not all and (min-width: 900px)` as the exact complement of the desktop test.
- 2026-12-05 — Choice: T1, generic styling: use left, right and collapsed classes for the Projects and Agents markup.
- 2026-12-05 — T2 accepted (band: self). Reviewed Agents state changes and repeated app-packages and app-views in the worker worktree: 135 passed and 28 existing browser/device skips. T3 owns the additional package regressions against the completed UI.
- 2026-12-05 — Choice: T2, Agents identity: match package items by item ID, falling back to member ID or title when the payload lacks an item ID.
- 2026-12-05 — Choice: T2, Agents URL history: replace the stale selection parameters in place and clear package selection during browser history navigation.
- 2026-12-05 — Choice: T2, Agents narrow layout: update package details in place and keep the tree and its Leads action reachable alongside them.
- 2026-12-05 — T4 drafts in parallel with T3. Its source remap waits for the integrated Agents code.
- 2026-12-05 — T3 accepted (band: self). Reviewed Agents UI, terminal and test diffs. Reran app-views, app-agents-decks and app-packages with six Playwright workers: 247 passed, 34 existing skips. Repeated the Chromium question-path and breakpoint checks 12 times each after the initial redraw race was addressed. T5 covers the remaining precise assertions from Spec 3.
- 2026-12-05 — Choice: T3, Agents storage: use `wheelchair.agents.listCollapsed` and `wheelchair.agents.sideCollapsed` on the persistent page wrapper.
- 2026-12-05 — Choice: T3, Agents empty tree: use a no-tree class to keep the list accessible without writing preferences.
- 2026-12-05 — Choice: T3, Agents divider and terminal layout: use 12px hover strips at the two grid boundaries and cap the visible terminal below the tabs.
- 2026-12-05 — Choice: T3, Agents breakpoint: restore desktop zoom or remove inline zoom styles on a media-query change and keep the existing scheduled initial path redraw.
- 2026-12-05 — Choice: T3, shared tab helper: remove unused callbacks and methods once Projects and Agents bind the helper.
- 2026-12-05 — Choice: T3, browser regression placement: add package and Agents cases to the already listed app-views spec, keeping the Firefox list unchanged.
- 2026-12-05 — T4 accepted (band: self). Reviewed the source-reference remappings from the comparison commit and checked 1,068 citations for valid ranges and both new index anchors for matching headings.
- 2026-12-05 — Choice: T4, guide organization: add dedicated desktop sidebar questions beneath the existing Projects and Agents answers and link each from the guide index.
- 2026-12-05 — T5 accepted (band: self). Reran all 14 sidebar cases across Chromium and Firefox. Reviewed direct dock-to-tree position, hit testing for the terminal controls, the linked agent/package/narrow sequence, and polling setup and route cleanup.
- 2026-12-05 — Choice: T5, viewport test: wait for the actual worker node after narrow load before counting requests.
- 2026-12-05 — Corrected the two new guide citations to end at the final shared helper boundary.
- 2026-12-05 — Verification attempt 1 found a short desktop dock gap at 1280×220 on `c1b867c6d`. Name guard and the completed six-spec browser run passed. See REMEDIATION-1.md.
- 2026-12-05 — T6 accepted (band: self). The new 220px terminal case failed in both engines with the previous rules. Independently reran the two targeted terminal cases and all 14 Agents sidebar cases after the fix.
- 2026-12-05 — Choice: T6, dock geometry: keep the 105px Threads tab offset in ordinary windows and give the terminal toolbar priority within the available space in short windows.
- 2026-12-05 — Choice: T6, dock drag: read the same computed height limit that CSS applies to restored heights.
- 2026-12-05 — Verification attempt 2 checked `46b17d237`. The 220px dock case and both Spec commands passed. Recorded one rare short-window risk. The full run covered the checked commit. Seven suites exited zero, and all six browser failures matched the comparison commit.
