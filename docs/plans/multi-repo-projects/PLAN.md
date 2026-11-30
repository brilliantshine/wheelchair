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

### Q2: Where do plan files (`docs/plans/<slug>/` and `docs/maps/`) live for a multi-repo thread?
- **Context:** Single-repo threads store `IDEA.md`, `PLAN.md`, `MAP.md`, and `artifacts/` under `docs/plans/<slug>/` inside the repo (`viewer/app/views.js:69`, `viewer/app/documents.js:13`).
- **Options:**
  1. **Primary repo (designated per multi-repo project):** One repo in the project is marked as the primary repo; plan files and maps live in `docs/plans/<slug>/` and `docs/maps/` there and travel in that repo's PR.
  2. **Hub/machine-side plan folder (outside all repos):** Plan files live in wheelchair's state directory on the machine, so no code repo gets `docs/plans/` commits.
- **Recommendation:** Option 1 — keeps plans versioned in git alongside code and reuses existing document/map flows.

### Q3: How should a multi-repo thread check out repos for agents?
- **Context:** Today each thread gets one worktree at `<stateDir>/worktrees/<project>/<branch>` and `wc.js git` runs inside `session.worktree` (`machine/service.js:675,1836`).
- **Options:**
  1. **One workspace folder with one worktree subfolder per repo:** Create `<workspace>/<repo-alias>/` (each on `wc/<thread-id>`) for every repo in the project; agent cwd is `<workspace>`, so sibling repos sit side-by-side (`./api`, `./web`) for reading, editing, and cross-repo tests. Only repos with commits are pushed and opened as PRs.
  2. **Lazy checkout on demand:** Start with only the primary repo checked out, and let the lead request worktrees for sibling repos as needed.
- **Recommendation:** Option 1 — immediate cross-repo visibility and natural relative paths; worktree creation is fast and unchanged repos are never pushed.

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

## Spec

### 1. Multi-repo project definition, storage, and management

- A multi-repo project is stored in hub `settings.json` (e.g., `multi_repo_projects`: array of `{ id, name, machine, repos: [{ alias, path }], primary? }`), identified by a stable project id (distinct from single-repo `(machine, path)` keys so single-repo projects remain untouched).
- Every repo in a multi-repo project must be a valid git repository on that project's `machine`, with unique normalized paths and unique short aliases (defaulting to the folder basename, disambiguated if two repos share a basename). Minimum 2 repos to create.
- On the **Projects** page, the user can create a multi-repo project by naming it, selecting a machine, and adding repos either individually (from discovered/saved repos or browsed paths) or via a "Scan folder" action that uses the machine's project scanner to list child git repos under a chosen parent folder for one-click selection.
- Users can later rename a multi-repo project, add or remove member repos (down to 2, or delete the group without deleting any git repos on disk), and pick it in **New thread** alongside single-repo projects.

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
