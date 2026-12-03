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

### Q1: How should post-verification block Done, and what happens when it finishes or is skipped?
- **Context:** Today, there is no Done button in the thread UI. After build verification and PR readiness pass, the lead posts the `done` card automatically, and only then runs the "Check it yourself" steps-only verifier silently before posting the `check` card (which triggers auto-merge if enabled).
- **Options:**
  1. **Run before the Done card:** Show the post-verification card (with Skip) once the PR is ready, before `done` is posted. While it runs, the hub refuses `done` (or holds off marking the thread Done). When the check finishes normally, `done` and `check` appear; clicking **Skip** stops the check and immediately accepts the thread as `done`.
  2. **Keep Done first, block auto-merge / finishing:** Post `done` first as today, then show the post-verification card with Skip while the steps-only verifier runs. Auto-merge waits until it finishes or is skipped.
  3. **Add an explicit Done button:** Add a manual Done button that stays disabled while post-verification runs and becomes clickable when it finishes (with Skip stopping the check and accepting Done immediately).
- **Recommendation:** Option 1 (run before the Done card) — it directly matches blocking Done while post-verification runs and letting Skip stop it and accept the thread as Done, without adding an extra manual click when the check passes.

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

## Spec

To be filled as Open Questions settle.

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
