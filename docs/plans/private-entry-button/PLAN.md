---
slug: private-entry-button
status: planning
created: 2026-12-06
---

# Open private entry from its card

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

### Q1. Where should the app remember the enrolled address?

The original design keeps the sign-in address in a bookmark outside the hub. The hub and machine service run under ordinary user accounts, so sending the broker's address through those services does not make it independently trusted. For either option, the owner enters the exact HTTPS address from administrator setup, and a request carries only its machine and code.

- **Save it in each browser.** Confirm the address once per machine on each browser you use. Changing the address stored by the hub or tool machine cannot change the saved value. This assumes the browser can trust the app page it loads.
- **Save it in Wheelchair settings.** Confirm the address once per machine and use it in every browser signed into that hub. Anyone who can modify the hub's settings files can replace the shared address.
- **Recommendation.** Save it in each browser. This removes the bookmark and keeps the saved address off the tool machine and the hub.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | The original plan forbids login through card links. | Replace that design decision for independently enrolled addresses and update the documentation that describes it. | Yes, Q1 | Open |
| 2 | Existing cards may predate the button. | Check card rendering and handoff data for stable machine identifiers and fallback behavior. | No | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Thorough planning. | Review both the click and where it leads. | user |
| 2 | Open the enrolled private entry page from the card. | Remove the need for a separate bookmark. | user |

## Spec

The waiting request card opens the enrolled HTTPS origin for the request's machine. The address is supplied by owner enrollment. The code is copied separately, and sign-in and paste are handled by the existing private page. Cards without an enrolled address retain access to the code and show how to reach the verified page or set up the button.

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
|---|-----------|--------------------|------|------------|------------|--------|

## Log
