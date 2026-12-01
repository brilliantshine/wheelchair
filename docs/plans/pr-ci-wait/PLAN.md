---
slug: pr-ci-wait
status: planning
created: 2026-12-01
---

# Skip the 5-minute PR wait on repos without CI

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: How should multi-repo projects handle the CI wait setting when member repos mix CI and no-CI?
- **Context:** Multi-repo projects are keyed as `multi:<id>` in hub settings (unlike single-repo projects keyed by path), and a thread may open PRs in multiple member repos where one has CI and another does not.
- **Options:**
  - **Per-repo in Auto, group override in Projects:** In `Auto`, each changed repo is evaluated on its own (its own workflow files / learned CI). On the Projects page, the multi-repo project has one override (`Auto` / `Wait 5 min` / `No wait`) that applies to all its repos when overridden.
  - **Per-repo settings everywhere:** Each member repo uses its own path-keyed setting and learned CI state; the multi-repo project page shows/edits each member's setting (or inherits from the member's standalone project setting).
- **Recommendation:** Per-repo in Auto, group override in Projects — matches how Verification works on the Projects page today while still letting mixed-CI multi-repo projects do the right thing automatically.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip designer/mockups for the Projects page control | The visible change is a single segmented setting row matching the existing Verification control on `viewer/pages/projects.js` | defaulted |
| 2 | Keep the 30-minute overall PR window, 60-second poll interval, and `pr-gate.js` / `auto-merge.js` rules unchanged; only change the 5-minute no-checks wait behavior | Directly matches IDEA.md's non-goals and isolates the change cleanly | defaulted |
| 3 | Default "Auto" mode uses workflow files + auto-learn: wait 5 minutes when GitHub reports no checks if the repo has `.github/workflows/*.yml`/`.yaml` files OR if the app has previously seen any CI check on a PR for that repo; otherwise skip the 5-minute wait. Per-project override supports `Auto`, `Wait 5 min`, and `No wait`. | Protects GitHub Actions repos from PR #1, skips the wait on no-CI repos immediately, and learns external CI automatically. | user |

## Spec

(Draft — grows as decisions land.)

- Per-project setting with three modes: `auto` (default), `wait` ("Wait 5 min"), `no-wait` ("No wait").
- In `auto`: wait 5 minutes on an empty `statusCheckRollup` if the repo has workflow files under `.github/workflows/` (`*.yml` or `*.yaml`) OR if the hub has recorded that CI checks were previously seen on a PR for that repo; otherwise treat an empty rollup as ready without the 5-minute wait.
- Auto-learn: whenever the hub observes a non-empty `statusCheckRollup` on a PR for a repo (e.g., in `pr-gate.js` or `auto-merge.js`), record that CI has been seen for that repo so future PRs wait in `auto` mode (unless overridden to `no-wait`).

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

- 2026-12-01: IDEA.md confirmed (`mode: thorough`). Overlap check via `session leads` found no active overlapping threads.
