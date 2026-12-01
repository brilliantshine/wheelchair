---
slug: packages-solid
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# Make feature packages solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

Map: `MAP.md` and `docs/maps/package-portability-and-views.md`. Parent plan:
`docs/plans/feature-packages/PLAN.md`.

## Open Questions

### Q1: What happens when only part of a package moves to another machine?
- **Context:** Handoff moves one thread at a time and keeps its id (MAP.md). Copying the
  package links alone leaves the other side missing: a coordinator can't direct, or tell
  when to finish, a member that's on another machine, and a moved member's "Part of" chip
  points at a coordinator that isn't there (`viewer/app/packages.js:11`, `:40`, `:60`).
- **Options:** (a) links travel; whatever is on the other machine shows "On another
  machine", and a moved part counts as finished once its pull request merges, checked on
  GitHub; (b) a coordinator's handoff takes all its open members with it, and a member
  can't be handed off alone; (c) package threads can't be handed off (contradicts IDEA.md).
- **Recommendation:** (a).

### Q2: Which archived packages show on the Agents tab?
- **Context:** The Agents tab lists unfinished leads plus those finished today
  (`viewer/pages/agents.js:148`); simply keeping archived coordinators in the API still hides
  older ones.
- **Options:** (a) only those archived today, in "Finished today", like other finished
  leads; (b) every archived package, in a folded "Archived packages" section.
- **Recommendation:** to decide after Q1.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is thorough | Collin's pick | user |
| 2 | Collapsed package groups are stored in the browser's `localStorage` (like `wheelchair.listWidth`), keyed by coordinator thread id; absent means expanded | Matches the existing per-browser sidebar width; survives reloads and new tabs | defaulted |
| 3 | No designer: the visible changes are a label and an existing tree shown read-only, using existing styles | Too small to need mockups | defaulted |

## Spec

(Grows as decisions land.)

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
