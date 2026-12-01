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

### Q1: How should the default "Auto" mode decide whether to wait 5 minutes when GitHub reports no checks?
- **Context:** GitHub returns an empty check list both for repos with no CI and right after a push before CI starts. We want repos without CI to finish immediately while still protecting repos with CI, with a per-project override (`Auto` / `Wait 5 min` / `No wait`).
- **Options:**
  - **Workflow files + auto-learn:** Wait 5 minutes if the repo has `.github/workflows/*.yml`/`.yaml` files OR if the app has ever seen a CI check on a PR for that repo; otherwise skip the wait.
  - **Auto-learn only:** Default to no wait on every new repo; as soon as GitHub ever reports a check on a PR for that repo, remember it and wait 5 minutes on future PRs (unless overridden).
  - **Workflow files only:** Wait 5 minutes only if `.github/workflows/` has workflow files; external CI repos must be overridden to `Wait 5 min`.
  - **Manual only:** Default to no wait (or 5-min wait) and rely purely on the per-project override.
- **Recommendation:** Workflow files + auto-learn — catches GitHub Actions repos from the very first PR, skips the wait on no-CI repos immediately, and still learns external CI (Vercel, Buildkite, etc.) automatically.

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

## Spec

(Grows as decisions land.)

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
