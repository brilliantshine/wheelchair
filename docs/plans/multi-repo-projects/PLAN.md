---
slug: multi-repo-projects
status: planning
created: 2026-11-29
---

# Native multi-repo projects

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q4: How should pull requests, readiness, and auto-merge work across multiple repos?
- **Context:** Today a thread has one `done.pr_url` and `done.head`, one PR gate check, and one auto-merge (`viewer/app/pr-gate.js:10`, `viewer/app/auto-merge.js:46`).
- **Options:**
  1. **One PR per changed repo on one Done card, with ordered auto-merge:** `done` lists every PR; readiness waits for all of them; if auto-merge is on, wheelchair merges them in the lead's declared order (stopping if any fails).
  2. **One PR per changed repo on one Done card, manual merge only:** Readiness waits for all PRs, but auto-merge is skipped for multi-PR threads so the user controls merge order.
- **Recommendation:** Option 1 — delivers the full end-to-end experience while letting the lead specify merge order (e.g., shared library before consumers).

### Q5: How should Project Lead, Project tools/keys, Try, and Handoff work for multi-repo projects?
- **Context:** Each of these currently keys on a single repo path or `.git` common dir (`viewer/app/project-lead.js:15`, `machine/lib/project-tools.js:45`, `machine/lib/try.js:32`, `viewer/app/handoff.js:77`).
- **Options:**
  1. **Full native support for Project Lead, per-repo tools/keys, and multi-repo Try; single-repo handoff unchanged (multi-repo handoff refused with a clear message or supported too — confirm scope).**
  2. **Full native support for all four including multi-repo Handoff.**
- **Recommendation:** Decide once Q1–Q4 are settled so the scope of each subsystem is concrete.

### Q6: Agree the mockups
- **Context:** Multi-repo projects add visible UI on the Projects page (creating/editing a multi-repo project and viewing its repos), New thread modal (picking a multi-repo project), and the Thread Done card (showing multiple PRs).
- **Options:** Review and iterate on designer mockups until agreed.
- **Recommendation:** Agree mockups alongside design questions before moving to review.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough` | User chose Thorough mode | user |
| 2 | Core workflow is one thread across multiple repos (plan, edit, verify together; one PR per changed repo) | User chose "One thread across multiple repos" over project groups or umbrella+child threads | user |
| 3 | Existing single-repo projects and threads keep their exact current identity, storage, and behavior with no migration | Keeps backward compatibility and zero risk to existing threads (`IDEA.md` Constraint) | defaulted |
| 4 | Multi-repo projects are hub-managed named groups of 2+ git repos on one machine, created by picking repos or scanning a parent folder, and editable later | User chose "Pick repos + folder scan": no forced disk layout while staying one-click for repos sharing a parent folder | user |
| 5 | Plan files (`docs/plans/<slug>/` and `docs/maps/`) live in each multi-repo project's designated primary repo and travel in that repo's pull request | User chose "In a designated primary repo": keeps plans versioned in git with code and reuses document/map flows | user |
| 6 | Multi-repo threads use one workspace directory with one git worktree subfolder per repo (`<workspace>/<alias>/`), each on branch `wc/<thread-id>`; `wc.js git --repo <alias>` targets a specific repo; only repos with commits ahead of their default branch are pushed and opened as PRs | Defensible default: immediate side-by-side visibility and cross-repo testing, zero wasted PRs for untouched repos, preserves machine-enforced worktree boundary | defaulted |

## Spec

### 1. Multi-repo project definition, storage, and management

- A multi-repo project is stored in hub `settings.json` (`multi_repo_projects`: array of `{ id, name, machine, repos: [{ alias, path }], primary }`), identified by a stable project id (distinct from single-repo `(machine, path)` keys so single-repo projects remain untouched).
- Every repo in a multi-repo project must be a valid git repository on that project's `machine`, with unique normalized paths and unique short aliases (defaulting to the folder basename, disambiguated if two repos share a basename). Minimum 2 repos to create. `primary` names one member repo's `alias` (defaults to the first repo added; changeable in project settings; removing the current primary requires selecting another primary).
- On the **Projects** page, the user can create a multi-repo project by naming it, selecting a machine, picking 2+ repos (individually or via "Scan folder" using the machine's project scanner), and marking one as primary.
- Users can later rename a multi-repo project, change its primary repo, add or remove member repos (down to 2, or delete the group without deleting any git repos on disk), and pick it in **New thread** alongside single-repo projects.

### 2. Primary repo, workspace layout, and git boundary

- **Plan files:** `docs/plans/<slug>/` (`IDEA.md`, `PLAN.md`, `MAP.md`, `artifacts/`, `COMPLETION.md`, `REMEDIATION-N.md`) and `docs/maps/` live in the thread's recorded primary repo worktree (`<workspace>/<primary-alias>/`). Existing threads keep the repo list and primary alias snapshotted when the thread started, so later edits to the project definition do not break in-flight threads.
- **Workspace & worktrees:** For a multi-repo thread, the machine service creates a workspace directory `<stateDir>/workspaces/<thread-id>/` (for the thread's lead/mapper/designer/reviewer/sub-lead), `<stateDir>/workspaces/<thread-id>-w<n>/` (for each worker, branching `wc-<thread-id>-w<n>` per repo from `wc/<thread-id>`), and `<stateDir>/workspaces/<thread-id>-<session>/` (for detached verifiers). Inside that workspace, each member repo is a git worktree at `<workspace>/<alias>/` (created under each repo's `repoQueue`, linking `node_modules` as single-repo worktrees do). Agent sessions launch with `cwd` set to `<workspace>`.
- **Git writes (`wc.js git`):** Gains an optional `--repo <alias>` flag. On a single-repo session, omitting `--repo` behaves identically to today (passing `--repo` is refused or must match). On a multi-repo session, `--repo <alias>` is required and the machine service resolves it strictly against the session's recorded `repos` map (`alias -> worktree path`), rejecting unknown aliases and any `--paths` escaping that repo's worktree.
- **Repo law (`repo-law.md`):** Each repo's own `CONTRIBUTING.md` (if present at `<workspace>/<alias>/CONTRIBUTING.md`) governs changes inside that repo.
- **Archive:** Archiving a multi-repo thread sweeps every repo worktree in the thread's workspace(s), committing dirty work as `WIP: archived` per repo and removing clean worktrees.

### Mockups

(To be listed once mockups are agreed.)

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

- 2026-11-29: `IDEA.md` confirmed; `PLAN.md` created; overlap check via `wc.js session leads` found no overlapping threads (`494e1f67881f` is Antigravity aside support).
