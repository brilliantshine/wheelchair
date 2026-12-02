---
slug: progress-task-dropdown
status: planning
created: 2026-12-01
---

# Expandable task list in the building progress card

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: What should each task row in the dropdown show?
- **Context:** A build task moves through waiting, in progress, done, or blocked. Showing only done vs. not done is simpler, while showing active/blocked states makes it obvious what workers are doing right now.
- **Options:**
  1. Task id, short title, and status (`Done`, `In progress`, `Waiting`, `Blocked`).
  2. Simple checklist: task id, short title, and only `Done` vs. `Not done`.
  3. Task id, short title, status, and which machine is running active tasks.
- **Recommendation:** Option 1 — status (`Done`, `In progress`, `Waiting`, `Blocked`) with task id and short title keeps each row to one clean line on a phone while showing what is actively running.

### Q3: Agree the mockups
- **Context:** Adding the expandable dropdown changes the visible pinned building progress card on both phone and desktop.
- **Options:** Agree the designer's mockups or request changes.
- **Recommendation:** Review the desktop and phone mockups once the designer delivers them.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | The task dropdown is collapsed by default, and its open/closed state for the pinned progress card survives progress card updates (re-renders and card replacements) in page memory, matching the `ideaOpen` pattern in `viewer/pages/thread.js`. | Keeps the pinned bar compact by default and prevents the dropdown from snapping shut whenever a task finishes and replaces the pinned card. | defaulted |
| 2 | Historical `progress` cards in the chat stream that carry tasks can also expand/collapse independently (keyed by card id), while cards without tasks (older cards, review/verify cards, or small-fix cards without tasks) render with no dropdown toggle. | Preserves backward compatibility with existing cards and keeps review/verify cards unchanged as stated in `IDEA.md`. | defaulted |
| 3 | Update any matching `docs/guide/` entry (and `docs/guide/README.md` if needed) if the user guide describes the building progress card. | Required by `CONTRIBUTING.md`. | defaulted |
| 4 | Carry the task list directly in an optional `tasks` array on `stage: build` (or absent `stage`) `progress` cards, posted by the sub-lead on each build progress update (and optional for small fixes). | Keeps progress cards self-contained across local, remote, archived, and small-fix threads without Markdown parsing of `PLAN.md`; cards without `tasks` render unchanged. | user |

## Spec

(In progress — Q1 settled: optional `tasks` array on build `progress` cards, forbidden on `review`/`verify` stages; validated in `viewer/app/card.js` and hub; populated by `sub-lead` per `protocol/app/sub-lead.md` and documented in `protocol/app/cards.md`. Remaining details will be finalized once Q2 and Mockups are settled.)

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
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-01: `IDEA.md` confirmed (`mode: thorough`). `session leads` checked; no active overlapping threads. Designer started (`design-1`).
