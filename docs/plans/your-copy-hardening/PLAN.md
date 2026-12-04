---
slug: your-copy-hardening
status: planning
created: 2026-12-03
---

# Make "Your copy" solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: Which of the 20 remaining small deferred items (D4–D10, D12–D24) should we fix?
- **Context:** D11 (capping the "in the way" file list to 50) is already in `main` from PR #130 (`machine/lib/try.js:8-20`). That leaves 20 smaller verification findings from the first build: 13 normal-use bugs (D5, D6, D7, D9, D10, D12, D13, D17, D20, D21, D22, D23, D24), 3 one-line safety fixes for rare corners (D4 mismatch Forget, D8 symlinked worktrees dir, D16 signal-killed git), and 4 truly rare corners (D14 post-checkout hook printing `warning: unable to unlink '`, D15 invalid UTF-8 filenames differing only in bad bytes, D18 leading-space/newline filenames in collision text, D19 untracked files inside an ignored nested git repo when the thread removes its ignore rule).
- **Options:**
  - `normal_plus_cheap`: Fix the 13 normal-use bugs plus the 3 one-line safety fixes (D4, D8, D16); record the 4 truly rare corners (D14, D15, D18, D19) as Accepted Risks.
  - `normal_only`: Fix only the 13 normal-use bugs; record all 7 rare corners (D4, D8, D14, D15, D16, D18, D19) as Accepted Risks.
  - `all_20`: Fix all 20 remaining items.
- **Recommendation:** `normal_plus_cheap` — matches Collin's preference to fix normal-use breakage and skip rare corners, while taking the three one-line safety fixes that protect against accidental ref deletion, symlinked state dirs, and killed git processes.

### Q2: How should Switch back confirm when files changed during a trial (D1)?
- **Context:** With D1, Switch back backs up changed/created files into a saved commit, clears them, and returns to the original branch. Need to confirm whether the Switch back confirmation tells Collin what will be backed up and cleared (as in the earlier reviewed design at `45b21ec`) or runs directly without extra wording.
- **Options:** To be finalized after reading commit `45b21ec` and `ab0e5c7` against current `main`.
- **Recommendation:** Follow the reviewed `45b21ec` / `ab0e5c7` designs unless something in current `main` requires an adjustment.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| W1 | 2026-12-03 | Check prior reviewed designs in commits `45b21ec` (D1) and `ab0e5c7` (D3) against current `machine/lib/try.js` (including multi-repo rejection, `nothing_new`, and Files panel placement added after PR #130) to verify there are no hidden conflicts or open UX forks. | no | pending |
| W2 | 2026-12-03 | Check `docs/guide/` to see whether a new guide entry for "Your copy" should be added per `CONTRIBUTING.md` line 43. | no | pending |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Plan mode set to `thorough`. | Chosen by Collin; this is the hardening follow-up and touches Collin's own working copy. | user |
| 2 | Drop D11 from scope (already implemented). | Mapper confirmed `wayPaths` already caps listed paths to 50 with a remaining count in `machine/lib/try.js:8-20`. | defaulted |
| 3 | Skip mockup designer for this thread. | Visible changes are small additions to the existing Your copy panel (Finish button, backup/recovery wording, and bug fixes reusing existing panel styles). | defaulted |

## Spec

To be filled as decisions land.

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

- 2026-12-03: Created `PLAN.md` after confirmed `IDEA.md` and `MAP.md` (`56ffcaa9a`). Checked `session leads`: no overlapping active threads.
