---
slug: project-setup-clone
status: planning
created: 2026-11-29
---

# Easier project setup and cloning

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: Where in the app should "New project" and "Clone from GitHub" live?
- **Context:** Today the New thread screen (`viewer/pages/new.js`) has the project picker and a "Save another repository" form, while the Projects page (`viewer/pages/projects.js`) shows project threads and settings.
- **Options:**
  - `new-thread`: On the New thread screen (alongside picking an existing project), with a link from Projects.
  - `both`: Built into both the New thread screen and the Projects page.
  - `projects-only`: On the Projects page only, then picked from New thread.
- **Recommendation:** `new-thread` — Starting a thread on a new machine is where the friction happens; keeping setup/clone there avoids duplicating UI while letting you start a thread right away.

### Q2: For a brand-new project folder, should wheelchair also create a GitHub repository?
- **Context:** Today normal threads fetch `origin` and branch worktrees from `origin/<default>` (`machine/service.js:674-698,732-744`), and PRs push to `origin`. A local-only repo without an `origin` remote currently fails to start a normal thread.
- **Options:**
  - `create-github`: Initialize git, make an initial commit, create a GitHub repo via `gh` (private by default, with a visibility toggle), and push `origin` so normal threads and PRs work right away.
  - `optional-github`: Offer a choice in the UI: create a GitHub repo (default) or keep it local-only (also updating worktree creation to work without `origin`, with PRs disabled until a remote is added).
  - `local-only`: Initialize git and make an initial commit locally only, and update worktree creation to work without `origin`.
- **Recommendation:** `create-github` — Wheelchair's normal workflow (worktrees from `origin/<default>` and PRs) expects a GitHub remote, and `gh` is already authenticated on the machine.

### Q3: Which folders count as "folders wheelchair can access" for duplicate detection and browsing?
- **Context:** Today Settings stores one default project folder, and the machine scans only its immediate non-hidden children (`machine/service.js:2015-2054`), plus saved directories and previously used thread paths. Repos nested inside category folders (like `~/projects/personal/wheelchair`) are missed by a 1-level scan.
- **Options:**
  - `default-recursive`: Default project folder scanned recursively up to 3 levels deep (skipping hidden folders, `node_modules`, and `.git` interiors), plus saved directories and previously used project paths on that machine.
  - `default-shallow`: Immediate children of the default project folder only, plus saved directories and previously used paths (matches today's scan).
  - `multi-root`: Allow configuring multiple root folders per machine in Settings, scanned recursively up to 3 levels, plus saved and previously used paths.
- **Recommendation:** `default-recursive` — Catches nested project layouts like `~/projects/personal/<repo>` without adding extra Settings complexity, while staying strictly within configured accessible folders.

### Q4: When a duplicate repo or project is detected, how should wheelchair route to the existing one?
- **Context:** A duplicate can be found either by matching canonical GitHub remote (`owner/repo`, case-insensitive across HTTPS/SSH) when cloning, or by matching an already-known/canonicalized folder path (including symlinks) when setting up a folder.
- **Options:**
  - `select-and-notify`: Auto-select the existing project in the picker, show a clear notice with its path (and a link to its Projects page), and skip creating/cloning a duplicate.
  - `redirect-projects`: Navigate directly to the Projects page for that existing project.
  - `prompt-before-route`: Pause and show a card/banner with the existing path and a button to switch to it.
- **Recommendation:** `select-and-notify` — Keeps any draft message you typed on New thread, avoids extra clicks, and clearly tells you which existing copy was selected.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | 2026-11-29 | Confirm how existing non-empty folders (with files but no `.git`) should behave during new-project init (commit existing files vs add `.gitignore`/README). | no | pending |
| 2 | 2026-11-29 | Confirm timeout for clone and GitHub repo-creation calls (`viewer/app/machine-client.js` defaults to 5s, which is too short for `git clone` / `gh repo create`). | no | pending |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Default clone destination when folder is left blank is `<default_folder>/<repo-name>` (from the machine's Default project folder in Settings); if no default folder is set, require choosing/entering a destination folder. | Matches the user's request ("the folder to put it in, if unspecified, uses the repo name") using the machine's existing Default project folder setting. | defaulted |
| 2 | Normalize GitHub URLs across HTTPS (`https://github.com/owner/repo[.git]`), SSH (`git@github.com:owner/repo[.git]`, `ssh://git@github.com/owner/repo[.git]`), and `owner/repo` shorthand into canonical lowercase `owner/repo` for validation, `gh` access checks, and duplicate matching. | Reuses the existing GitHub origin normalization pattern (`machine/service.js:99-104`) and avoids false negatives between HTTPS and SSH clones. | defaulted |
| 3 | Validate GitHub URL accessibility via `gh repo view` (using the machine's `gh` auth) before cloning, and refuse non-GitHub URLs or inaccessible repos with a clear error before creating any folder. | Meets IDEA.md constraint that cloned URLs must be valid GitHub URLs accessible to the user's GitHub account, without leaving empty or broken folders behind. | defaulted |

## Spec

(In progress — will be filled in as Open Questions settle.)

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

- 2026-11-29: Plan created after confirmed IDEA.md and MAP.md (`01563eb2`). Checked `session leads`: no overlapping active threads.
