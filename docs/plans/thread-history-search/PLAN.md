---
slug: thread-history-search
status: planning
created: 2026-12-12
---

# Search inside a thread

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

None recorded.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Plan the full search flow in Thorough mode. | Collin chose Thorough and confirmed the idea. | user |
| 2 | Run the engineering pilot and save its result with this plan. | Collin requested a trial for this feature. | user |

## Spec

Draft scope. Add in-thread search for visible conversation text beyond the current window. Selecting a match opens its message in context using the existing historical row navigation. Final behavior, API boundaries and validation follow the design comparison.

### Prior mockups

The starting references are the phone and desktop search mockups in `docs/plans/long-thread-chat/artifacts/` at `4836c75ed`. The prior scope is in `docs/plans/long-thread-chat/PLAN.md` at `891d9aa50`.

## Engineering pilot

### Initial approach (estimate)

Add a mutually exclusive search mode to the authenticated compact chat route in `viewer/app/routes.js`. In `viewer/app/compact.js`, match eligible visible conversation rows after applying the import cutoff and assigning row keys, immediately before page selection. Return a bounded list of snippets and row keys in a search-specific response. Keep the first-pass match and snippet rule in that compact module so it has the same visibility and identity inputs as row lookup. The route owns validation and response dispatch. The thread page controller and styles own the search panel and request lifecycle, and use the existing row-focus operation for navigation. Expect changes in compact chat, its route, the thread page assets and their API/browser checks. This is an estimate to compare with the specialist's design.

### Fixed follow-up for the scratch exercise

Add an optional case-sensitive search control, off by default. With the control on, searching `Alpha` must find text containing the exact sequence `Alpha` and omit rows whose only occurrence is `alpha` or `ALPHA`. Keep current case-insensitive behavior when it is off. Preserve visible-history and import boundaries, result order and limits, snippet accuracy, and the ability to open a match that was outside the loaded window. Exercise both settings against the same mixed-case fixture with an older match. The case-sensitive control is only for the scratch exercise.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log
