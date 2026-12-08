---
slug: desktop-header-menu
status: planning
created: 2026-12-08
---

# Less crowded thread header on wide screens

**Idea:** `IDEA.md` — read it first. Map: `MAP.md` and `docs/maps/thread-header-actions.md`.

## Open Questions

### Q1: Which controls stay in the bar on wide screens?
- **Context:** Today at >=900px every action sits inline in `.head-actions` and wraps: 2 rows at 1280px, 4 rows at 900px with Group, PR and Mockups (MAP.md). Agents is also reachable from the live lead chip.
- **Options:** (a) Mockups and the pull request link stay; Group, Open in terminal, Verification, Agents, Export, Archive go in a ⋯ menu. (b) Mockups and Verification stay; the rest go in ⋯. (c) Only Mockups stays; everything else, including the PR link, goes in ⋯.
- **Recommendation:** (a).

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
| 3 | `docs/guide/threads.md` (and `asides-diagrams-mockups.md` where it cites the header) is updated with the code. | `CONTRIBUTING.md:43` requires user docs to change with behaviour. | defaulted |

## Spec

To be written as decisions land.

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
