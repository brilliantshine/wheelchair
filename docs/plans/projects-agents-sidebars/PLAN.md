---
slug: projects-agents-sidebars
status: ready-for-review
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

## Spec

### 1. Add the Threads edge tabs

- At 900 CSS pixels and wider, give the Projects and Machines sidebar and the Agents lead list and details panel an independent hide/show button. Use the Threads chevron tab from `viewer/pages/thread.html` and `viewer/pages/thread.css` as the visual reference. Reveal the tab on divider hover and keyboard focus. Match Threads for touch on a wide screen, including no-hover devices, and reduced motion. When a pane is hidden, move its tab to the outer edge of the same side. Match each open tab to the actual divider position, including if the page has a scrollbar.
- Keep each button outside the pane it controls, available to Tab and activatable with Enter or Space. Provide a visible focus indicator, a current Show/Hide accessible label and tooltip naming the pane, and accurate `aria-expanded` and `aria-controls`. The hidden pane leaves the layout and focus order.
- All three panes start open on a fresh browser. Save each setting independently in browser local storage with keys separate from Threads. Restore it after reload and navigation. If storage is unavailable, toggling still works for the current visit. Narrow layouts ignore the preferences without replacing them.
- Share the generic tab styling and reveal behavior where it fits. Keep Threads' existing layout, switches, saved preferences and resize behavior. Sidebar resizing is outside this change.

### 2. Apply collapse to Projects and Agents

- On Projects, the whole Projects and Machines sidebar closes and the main view expands into its space. Preserve the selected project or All projects, the selected Work, Board or Settings tab, and the URL. Let the existing stage overflow handling react to the changed width. Below 900px, preserve both the stacked sidebar at intermediate widths and the phone project selector at the narrowest widths.
- On Agents, either or both panes can close and the tree gets the freed space. Keep the lead, agent or Internal selection and selected details through a toggle. Selecting an agent with the details pane closed updates the selection and details that appear when reopened. Do not re-render the page just to toggle a pane. Keep toggle buttons and preferences outside the DOM replaced during polling so a refresh of an existing tree retains toggle focus and current visibility.
- If there is no lead tree yet, show the existing lead list and empty state as applicable, including the Archived packages section. Hide both toggles until a tree is available, then reapply the saved settings. This keeps the only way to select an archived package visible without changing the saved lead-list setting.
- Let tree sizing and question paths respond to the new width. Keep the terminal open when toggling panes. On desktop, the docked terminal starts at the tree's left edge when the lead list is open and at the viewport's left edge when it is closed. Retain full screen and phone terminal behavior. Below 900px, keep the existing Leads, tree and details navigation.

### 3. Update the user guide and verify

- Document where the tabs are and how to restore hidden panes in `docs/guide/projects-and-tools.md` and `docs/guide/agents-and-models.md`. Update `docs/guide/README.md` and source references affected by any line shifts.
- Extend the existing Projects and Agents Playwright coverage. Exercise pointer hover at a divider and at an outer edge, keyboard activation and focus, both panes closed on Agents, state independence and reload, preserved selections, refresh with a focused Agent toggle, the no-tree/archived-only case, terminal alignment, and narrow navigation with saved desktop preferences. Check at 900px and on each side of the relevant existing responsive transitions. Use both Chromium and Firefox through the existing spec coverage. Keep the existing Threads collapse tests passing.
- Run `node --test machine/test/name-guard.test.js`.
- Run `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/app-views.spec.js viewer/test/app-agents-decks.spec.js viewer/test/app-packages.spec.js viewer/test/app-assistant-popup.spec.js`.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** Intent (Gemini / gemini-4-neon) and mechanics (GPT / gpt-6.2-sol). Cross-family review.
**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log
