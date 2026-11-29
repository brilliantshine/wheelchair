---
slug: background-panel-grouping
status: planning
created: 2026-11-28
---

# Group background panels on Settings and New thread

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q3: Agree the mockups
- **Context:** Designer started to show the grouped Settings and New thread layouts over a custom background on desktop and phone.
- **Options:** Confirm the mockups or request adjustments.
- **Recommendation:** Review and agree before locking the Spec.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 1 | `viewer/test/background-settings-surfaces.spec.js` loops over 8 Settings categories and omits Shared tools; `viewer/pages/settings.js:3` comment also says 8 categories while the array has 9. | Cover Shared tools in the Settings background surface test and keep the comment accurate. | no | pending |
| 2 | `viewer/pages/background.css:12` has `.settings .panel > :is(.models, .writing, .background-editor) > div:first-child` which no longer matches because `.catview` and `.block` sit in between. | Clean up dead/duplicate selectors between `background.css` and `settings.css` when consolidating Settings surface rules. | no | pending |

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Plan mode set to `thorough`. | Collin picked Thorough on the mode question card. | user |
| 2 | Scope includes Settings (all 9 tabs), New thread, Agents, and Features. | Collin picked grouping all four pages so stacked floating headings are consistent across the app. | user |
| 3 | Settings uses one cohesive block per logical section (not one giant wall for the whole tab). | Collin picked per-section grouping so headings, descriptions, and controls stay grouped together while the background still peeks through between major sections. | user |

## Spec

### Scope
- **Settings** (all 9 categories: You, AI providers, Usage and balancing, Models, Assistant and project leads, Threads, Agent behavior, Project tools, Shared tools).
- **New thread** (`viewer/pages/new.html`, `new.css`, `background.css`): move `New thread` centered to the top inside the main form block (extending the block upward); keep **Saved directories** as its own separate block below.
- **Agents** (`viewer/pages/agents.js`, `agents.css`, `background.css`): group the stacked header elements above the tree (heading, thread title, count, finished bar, path legend) instead of separate floating pills per line.
- **Features** (`viewer/pages/features.html`, `features.js`, `features.css`, `background.css`): group section/stage headers with their content instead of floating standalone strips.

(Settings grouping granularity and mockups pending Q2 and Q3.)

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-11-28: IDEA.md confirmed, MAP.md completed, PLAN.md created.
