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

### Q1: Which pages should be grouped in this change?
- **Context:** Mapping found fragmented single-line heading boxes over a custom background on Settings (multiple tabs) and New thread (floating `New thread` heading), and also on **Agents** (up to five separate floating pills stacked above the tree: heading, thread name, count, finished bar, path legend) and **Features** (separate `.section-head` and `.stage-head` boxes above lists).
- **Options:**
  1. `settings-new-plus-agents-features` — Settings, New thread, Agents, and Features
  2. `settings-new-only` — Only Settings and New thread
- **Recommendation:** `settings-new-plus-agents-features` — Agents and Features have the same stacked-single-line issue, so grouping them too keeps the whole app consistent.

### Q2: How big should the background groups in Settings be?
- **Context:** On Settings tabs like **AI providers**, **You**, **Usage and balancing**, **Project tools**, and **Shared tools**, headings and descriptions currently sit in separate strips from the lists and controls under them, whereas **Models** and **Balancing** already group each section's heading, description, and boxes into one cohesive panel.
- **Options:**
  1. `per-section` — One cohesive block per logical section (e.g. Harnesses heading + list together; Accounts heading + provider groups together; Theme heading + controls together; Background heading + controls together; Project/Shared tools grouped into one block), with the background still peeking through between major sections.
  2. `whole-tab` — One single large panel for the whole right-hand Settings tab, with the background only showing in the outer margins.
- **Recommendation:** `per-section` — keeps related headings and controls cleanly grouped without hiding the background image behind one giant wall.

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

## Spec

(In progress — will be filled as Open Questions settle.)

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
