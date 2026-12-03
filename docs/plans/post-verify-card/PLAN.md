---
slug: post-verify-card
status: planning
created: 2026-12-02
---

# Post-verification card with Skip

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: When you click Skip, should auto-merge still merge the pull request?
- **Context:** Today, `viewer/app/auto-merge.js` requires a `check` card with at least one `agent: matched` step and no broken steps before auto-merging. When post-verification is skipped, no agent tried the "Check it yourself" steps.
- **Options:**
  1. **Leave merging to you:** Skipping post-verification accepts the thread as Done, but auto-merge does not merge that PR automatically; you merge it from the Done card's pull request link.
  2. **Allow auto-merge to proceed:** Clicking Skip means accepting the PR without the post-check, so auto-merge proceeds if build verification passed and the PR is ready.
- **Recommendation:** Option 1 (leave merging to you) — safer when the post-check steps were not run, while still letting the thread finish as Done immediately.

### Q3: Agree the mockups
- **Context:** The designer is drafting mockups for the new post-verification card (running, skipped, and finished states) at mobile and desktop widths.
- **Options:** Agree the mockups or request adjustments.
- **Recommendation:** Review the designer's mockups once they arrive.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | Collin chose Thorough to cover restarts, races, multi-repo, and tests in one pass. | user |
| 2 | Post-verification means the "Check it yourself" steps-only agent run. | Collin confirmed this is the step that runs without a card today. | user |
| 3 | The post-verification card settles in place in the thread history when finished or skipped (never vanishes). | Matches every other interactive card in wheelchair (`question`, `approval`, `command`, `sudo`), keeping a clear record of whether post-verification ran or was skipped. | defaulted |
| 4 | Post-verification ("Check it yourself") runs before the `done` card is accepted. | Collin chose to show the post-verification card (with Skip) after PR readiness and before `done`, blocking `done` while it runs; finishing normally leads to `done` + `check`, and clicking Skip stops the check and immediately accepts the thread as `done`. | user |

## Spec

### Core lifecycle (settled so far)
- For a full-verification cycle, once PR readiness passes (PR is ready or merged at the pushed head), the lead runs the "Check it yourself" post-verification **before** posting `done`.
- While post-verification is running for the current head:
  - A dedicated `post_verify` card appears in the thread showing that post-verification is running, with a **Skip** button.
  - The hub blocks `done` from being accepted while an active (running) `post_verify` card exists for the thread.
- **Normal completion:** When the steps-only verifier finishes (or reaches its retry/not-tried limit), the lead marks/resolves the `post_verify` card as finished (settling it in place in the thread), posts `done`, and then posts `check` for that `done` head.
- **Skip:** When Collin clicks **Skip** on the running `post_verify` card:
  - The hub marks the `post_verify` card as skipped (settled in place, button disabled), stops any live steps-only verifier session for the thread, and delivers the skip press to the lead.
  - Because `post_verify` is no longer running, `done` is unblocked: the lead immediately posts `done` (with no `check` card).
- Quick and Skip verification modes never run post-verification and never post a `post_verify` card.
- Remaining detail (auto-merge on Skip, exact card fields/API, multi-repo & restart semantics, mockups, and validation commands) will be folded in once Q2 and Q3 settle.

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

- 2026-12-02: IDEA.md confirmed; PLAN.md created (`status: planning`); checked `session leads` (no active overlaps); designer started for card mockups.
