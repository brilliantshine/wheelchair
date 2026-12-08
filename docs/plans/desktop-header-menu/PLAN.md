---
slug: desktop-header-menu
status: planning
created: 2026-12-08
---

# Less crowded thread header on wide screens

**Idea:** `IDEA.md` — read it first. Map: `MAP.md` and `docs/maps/thread-header-actions.md`.

## Open Questions

### Q3: Agree the mockups

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough. | Collin picked it on the mode card. | user |
| 2 | This reverses thread-header-menu's "desktop unchanged" decision (its Decision 4 / Spec §1) for wide screens; the phone header keeps its current behaviour. | The point of this thread; IDEA.md Not doing excludes phone changes. | defaulted |
| 4 | On wide screens only Mockups stays in the bar; Group, the pull request link, Open in terminal, Verification, Agents, Export and Archive all move into a ⋯ menu. | Collin picked "Only Mockups" (Q1, card 1197629c) after seeing the mockups. | user |
| 5 | On wide screens the title and the info line each stay on one line: a long title ends in … with the full title on hover; the info line scrolls sideways, as on phones. Status badge and lead chip sit on the second line before the info (as in the mockups). | Collin picked "One line, cut with …" (Q2, card 3526a21f). | user |
| 3 | `docs/guide/threads.md` (and `asides-diagrams-mockups.md` where it cites the header) is updated with the code. | `CONTRIBUTING.md:43` requires user docs to change with behaviour. | defaulted |

## Spec

### Wide-screen bar contents (>=900px)

- In view: title, status badge, lead chip, info line, Mockups (when the thread has mockups), ⋯.
- In ⋯: Group, Pull request #N, Open in terminal, Verification, Agents, Export, Archive.
- Title one line with … (full title on hover); second line: status badge, lead chip, then the info line, one line that scrolls sideways.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
