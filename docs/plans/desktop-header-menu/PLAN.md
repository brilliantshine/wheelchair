---
slug: desktop-header-menu
status: planning
created: 2026-12-08
---

# Less crowded thread header on wide screens

**Idea:** `IDEA.md` — read it first. Map: `MAP.md` and `docs/maps/thread-header-actions.md`.

## Open Questions

### Q2: What do the title and info line do on wide screens?
- **Context:** At 900–1100px the header column is 400–470px; the title block wraps and the meta line runs to several lines, so moving buttons alone will not give one row (MAP.md item 2). The phone header forces one-line title and meta.
- **Options:** (a) One line each with "…" (full title on hover), like phones. (b) Keep wrapping; accept a taller header on narrow desktops.
- **Recommendation:** (a).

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
| 3 | `docs/guide/threads.md` (and `asides-diagrams-mockups.md` where it cites the header) is updated with the code. | `CONTRIBUTING.md:43` requires user docs to change with behaviour. | defaulted |

## Spec

### Wide-screen bar contents (>=900px)

- In view: title, status badge, lead chip, info line, Mockups (when the thread has mockups), ⋯.
- In ⋯: Group, Pull request #N, Open in terminal, Verification, Agents, Export, Archive.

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
