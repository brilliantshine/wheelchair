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

### Q5: Should thread handoff (export/import) support multi-repo threads in this change?
- **Context:** Single-repo handoff exports one GitHub repository, branch, head, and stage (`viewer/app/handoff.js:77`, `viewer/app/handoff-import.js:37`). Supporting multi-repo handoff requires a v2 handoff format carrying all changed repos, claim commits across them, and matching every repo on import.
- **Options:**
  1. **Support multi-repo handoff too:** Extend the handoff file format to carry all repos/branches/heads in a multi-repo thread, push/claim them on export, and match all repos on import.
  2. **Keep handoff single-repo for now:** Refuse export on multi-repo threads with a plain message ("Handoff is only supported for single-repo threads right now") and leave multi-repo handoff for a later thread.
- **Recommendation:** Option 2 — avoids adding complex multi-repo claim/divergence logic to an already large change, while failing cleanly and predictably.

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
| 7 | Multi-repo threads open one PR per changed repo on one `done` card; readiness waits for all PRs; when auto-merge is on, wheelchair waits until all PRs are ready and merges them in the lead's declared order, halting and alerting the user on any failure | User chose "Wait for all, then merge in order" | user |
| 8 | Each multi-repo project gets one Project Lead with a read-only workspace containing sparse clones of all member repos (refreshed together) and scoped to that multi-repo project's threads | Natural extension of single-repo Project Lead to a multi-repo project | defaulted |
| 9 | Project tools and keys remain stored per git repo (`.mcp.json`, `.wheelchair/tools/`, per-repo key store); the multi-repo project's Settings tab lets the user pick a member repo to edit its tools/keys, and a multi-repo thread merges tools from all member repos (namespacing collisions as `<alias>_<tool>` or reporting them in the project-tools card) | Avoids inventing a second non-git tool storage layer while making every member repo's tools available to agents | defaulted |
| 10 | Try on a multi-repo thread switches every changed repo in the project to its thread branch together (checking cleanliness on all of them first) and restores them together | Keeps Try safe and atomic across repos | defaulted |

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

### 3. Pull requests, readiness, and ordered auto-merge

- **Multi-PR `done` card:** On a single-repo thread, `done` keeps its existing `pr_url` and `head` fields unchanged. On a multi-repo thread, `done` accepts `prs: [{ repo, pr_url, head }]` (1+ entries, ordered by desired merge order; `repo` is the member repo's alias; `pr_url` and `head` are each repo's PR URL and 40-hex pushed tip), while `pr_url`/`head` are omitted (or single-PR legacy fields remain single-repo only).
- **PR readiness gate (`pr-gate.js` / `cards.js`):** For a multi-PR `done` card, the hub validates every entry in `prs` against GitHub (head branch matches `wc/<thread-id>`, base matches that repo's `default_branch`, head OID matches `head`, and PR is merged or ready to merge). If any PR is not ready, `card.js` refuses with the specific repo alias and reason.
- **Ordered auto-merge (`auto-merge.js`):** When auto-merge is enabled and all gates pass (including `verified: true` on `full` verification), the hub re-checks readiness for **all** unmerged PRs in `done.prs` first. Only if every unmerged PR is ready at its exact `head` does it merge them sequentially in `done.prs` order. If merging PR `k` fails, it stops immediately, records which PRs merged and which failed, and posts a "Not merged automatically" `needs` card naming the merged PRs and the failing PR/reason.
- **Merged card & stubs (`threads.js`):** A multi-repo thread's `merged` card posts once all PRs in `done.prs` are merged; a `depends_on_parent: true` stub waits until every PR in the parent's `done.prs` has merged.
- **After-done fixes & Check it yourself:** Step 9 checks `gh pr view` per PR in `done.prs`; fixes can update any open PR(s) and post a new `done` card with the updated `prs` array. Step 10 (`check` card) keys on a composite head digest (or `heads` map / primary+sorted heads) matching the latest `done` card.

### 4. Project lead, project tools/keys, and Try

- **Project lead:** Keyed by the multi-repo project's `id` (with `machine`). Its read-only folder is a workspace containing sparse clones of every member repo; `refresh` updates all of them together. Its `threads`/`thread`/`start` actions operate on all threads belonging to that multi-repo project.
- **Project tools & keys:** Stored per repo as today. On the multi-repo project's **Settings** tab, a repo selector lets the user view/edit tools and keys for each member repo. At session start, the machine merges tools from all member repos (flagging duplicate server names in the project-tools problem card rather than silently overwriting).
- **Try:** Switching a multi-repo thread checks all changed member repos for cleanliness first; if any is dirty, refuses without switching any repo. On success, checks out each changed repo's thread branch and records the previous refs per repo so restoring switches all of them back together.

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
