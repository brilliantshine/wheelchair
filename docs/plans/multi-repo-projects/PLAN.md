---
slug: multi-repo-projects
status: ready-for-review
created: 2026-11-29
---

# Native multi-repo projects

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all open questions settled.)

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
| 9 | Project tools and keys remain stored per git repo (`.mcp.json`, `.wheelchair/tools/`, per-repo key store); the multi-repo project's Settings tab lets the user pick a member repo to edit its tools/keys, and a multi-repo thread merges tools from all member repos (flagging duplicate server names in the project-tools problem card) | Avoids inventing a second non-git tool storage layer while making every member repo's tools available to agents | defaulted |
| 10 | Try on a multi-repo thread switches every changed repo in the project to its thread branch together (checking cleanliness on all of them first) and restores them together | Keeps Try safe and atomic across repos | defaulted |
| 11 | Thread handoff (export/import) stays single-repo for now; exporting a multi-repo thread is refused with a plain message | User chose "Keep handoff single-repo for now" to keep scope focused and reliable | user |
| 12 | Agreed to all three UI mockups: `mockup-projects-multi-repo.html`, `mockup-create-multi-repo-modal.html`, and `mockup-done-card-multi-pr.html` | User pressed "Agree to all three mockups" | user |

## Spec

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| `docs/plans/multi-repo-projects/artifacts/mockup-projects-multi-repo.html` | Projects page Work tab showing a multi-repo project and its member repos | 1280×800 |
| `docs/plans/multi-repo-projects/artifacts/mockup-create-multi-repo-modal.html` | Create multi-repo project sheet (name, machine, repo picker, folder scan, primary selector) | 390×844 |
| `docs/plans/multi-repo-projects/artifacts/mockup-done-card-multi-pr.html` | Done card inside a multi-repo thread with ordered PRs | 390×844 |

### 1. Multi-repo project model, storage, and hub API (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/state.js`, `machine/lib/projects.js`)

- **Data shape in `settings.json`:** Add `multi_repo_projects` (array, default `[]`), where each item is:
  ```json
  {
    "id": "<12 lowercase hex chars>",
    "name": "<trimmed non-empty string, 1..80 chars>",
    "machine": "<machine name>",
    "repos": [
      { "alias": "<short name>", "path": "<normalized absolute repo path>" }
    ],
    "primary": "<alias of one entry in repos>"
  }
  ```
- **Identity & backward compatibility:**
  - Single-repo projects keep their existing `(machine, normalizedPath)` key and behavior untouched.
  - A multi-repo project's synthetic project key is `"multi:" + id`. `normalizeProjectPath("multi:<id>")` returns `"multi:<id>"` unchanged. Because no absolute filesystem path starts with `"multi:"`, `settings.projectKey(machine, project)`, `project_verification[project]`, `templates[].scope`, `lessons[].project`, `projectLead.identity(machine, project)`, and thread grouping in `viewer/pages/threads.js` all work seamlessly for both single-repo and multi-repo projects without collisions.
- **Validation rules (hub + machine):**
  - `machine` must be a registered machine.
  - `name` is trimmed, 1–80 chars, unique per machine (case-insensitive) among `multi_repo_projects`.
  - `repos` must have at least 2 entries. Each `path` is normalized (`normalizeProjectPath`) and verified by the target machine to exist and contain `.git` (reusing `hasGit` in `machine/lib/projects.js`). Normalized paths must be unique within the project.
  - Each `alias` must match `/^[a-zA-Z0-9._-]+$/`, length 1–64, not `.` or `..`, and be unique within the project (case-insensitive to avoid macOS/WSL collisions). When omitted on input, default to `path.basename(path)` sanitized to allowed chars, appending `-2`, `-3`, ... on collision.
  - `primary` must match one entry's `alias` (defaults to `repos[0].alias` on create). Removing the current primary repo is refused (`400`) unless the update simultaneously sets `primary` to a remaining repo's alias.
- **Hub routes (`viewer/app/routes.js`):**
  - `GET /wheelchair/api/multi-repo-projects` (and included in `GET /wheelchair/api/projects` / `GET /wheelchair/api/settings` snapshots): returns `multi_repo_projects` alongside single-repo projects.
  - `POST /wheelchair/api/multi-repo-projects`: validates inputs + calls machine to validate repo paths, generates `id`, persists in `settings.json`, returns `201 { project }`.
  - `PUT /wheelchair/api/multi-repo-projects/:id`: updates `name`, `repos`, and/or `primary` (machine is immutable); validates all rules above; persists and returns `200 { project }`.
  - `DELETE /wheelchair/api/multi-repo-projects/:id`: removes the group from `settings.multi_repo_projects` and stops its project lead session if live; never deletes git repos on disk or existing threads. Existing threads keep their `thread.multi_repo` snapshot.
  - `POST /wheelchair/api/multi-repo-projects/scan`: takes `{ machine, folder }`, forwards to a machine route (`POST /v1/projects/scan-folder`) that runs `scanProjects` in `machine/lib/projects.js` under `folder`, and returns `{ repos: [{ alias, path }] }`.
- **Thread creation (`viewer/app/threads.js`):**
  - When `POST /wheelchair/api/threads` receives `project: "multi:<id>"`, the hub looks up `id` in `settings.multi_repo_projects` (refusing `404` if missing or `400` if `machine` does not match), skips the single-repo `.git` check on `"multi:<id>"` (instead verifying member repos on the machine), and snapshots `thread.multi_repo = { id, name, primary, repos: repos.map(r => ({ alias: r.alias, path: r.path, default_branch: null, worktree: null })) }` onto the thread record.
  - Existing threads are insulated from later edits/deletions of the multi-repo project definition because they use their `thread.multi_repo` snapshot.

### 2. Machine workspace, worktrees, git boundary, and archive (`machine/service.js`, `viewer/app/sessions.js`, `viewer/app/wc.js`)

- **Workspace layout:**
  - Single-repo threads keep `<stateDir>/worktrees/<project>/<branch>` unchanged.
  - Multi-repo threads receive `multi_repo: { id, primary, repos: [{ alias, path }] }` on session start (`viewer/app/sessions.js`).
  - Machine creates a workspace root directory:
    - Thread workspace (lead, mapper, designer, reviewer, sub-lead): `<stateDir>/workspaces/<thread-id>/`
    - Worker workspace: `<stateDir>/workspaces/<thread-id>-w<n>/` (each repo checked out on branch `wc-<thread-id>-w<n>` cut from `wc/<thread-id>`)
    - Verifier workspace: `<stateDir>/workspaces/<thread-id>-<sessionName>/` (each repo detached at `wc/<thread-id>`)
  - Inside `<workspace>/`, for each `{ alias, path }` in `multi_repo.repos`, machine runs worktree creation under `inRepoQueue(path)` placing the worktree at `<workspace>/<alias>/` (linking `node_modules` and writing git excludes just like single-repo worktrees).
  - If creating any repo's worktree fails mid-setup, machine cleans up any worktrees already created in that failed workspace attempt and returns an error naming the failing repo alias.
  - Machine records `session.worktree = workspace` and `session.repos = { [alias]: { path, worktree, branch, default_branch } }` and returns `{ worktree: workspace, repos: session.repos, primary_worktree: session.repos[primary].worktree }` to the hub. Hub persists `thread.worktree = workspace`, each repo's `worktree` and `default_branch` on `thread.multi_repo.repos`, and `thread.default_branch = session.repos[primary].default_branch`.
  - Agent sessions start with `cwd = workspace` so sibling repos are immediately visible at `./<alias>/`.
- **Git write boundary (`viewer/app/wc.js`, `machine/service.js`):**
  - `wc.js git` accepts `--repo <alias>` (for any `git` subcommand: `fetch`, `commit`, `merge`, `cherry-pick`, `revert`, `push`, `pr`) and includes `repo` in the JSON payload to `POST /v1/agent/git`.
  - On a single-repo session: `repo` must be omitted (passing `repo` returns `400`: `"--repo is only used in multi-repo threads"`), and `cwd` remains `session.worktree`.
  - On a multi-repo session: `repo` is required (omitting it returns `400`: `"multi-repo thread requires --repo <alias>"`). Machine resolves `session.repos[repo]` strictly from the authenticated session's recorded map (never trusting caller-supplied filesystem paths), refuses unknown aliases (`400`), runs git/gh with `cwd = session.repos[repo].worktree`, and validates `--paths` stay inside that repo's worktree.
- **Plan discovery & document reads (`viewer/app/views.js`, `viewer/app/documents.js`, `viewer/app/remote-plan.js`, `viewer/app/cards.js`):**
  - Add a shared helper `primaryRepo(thread)` returning `{ path, worktree, default_branch }` (for single-repo: `thread.project`, `thread.worktree`, `thread.default_branch`; for multi-repo: the `thread.multi_repo.repos` entry matching `thread.multi_repo.primary`).
  - Plan discovery (`views.js`), `MAP.md`/`IDEA.md`/`PLAN.md` reads (`documents.js`, `remote-plan.js`), and `artifact`/`diagram`/`image.mockup` path resolution (`cards.js`) all use `primaryRepo(thread)`.
- **Archive (`machine/service.js`):**
  - Archiving a multi-repo thread iterates through every repo worktree inside the thread's workspace(s), committing dirty files as `WIP: archived` per repo where possible, removing clean worktrees (preserving any mid-rebase worktree), and removing empty workspace directories.

### 3. Multi-PR `done` card, PR gate, ordered auto-merge, `check` card, `merged` card, and stubs (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/pr-gate.js`, `viewer/app/auto-merge.js`, `viewer/app/threads.js`)

- **`done` card contract:**
  - Single-repo thread: unchanged (`pr_url` and `head` required; `prs` forbidden).
  - Multi-repo thread: `prs` required (non-empty array of `{ repo, pr_url, head }`, ordered by desired merge order; `pr_url` and `head` top-level fields forbidden). Validation:
    - Each `repo` must match an alias in `thread.multi_repo.repos`; no duplicate `repo` aliases or duplicate `pr_url`s.
    - Each `pr_url` must match `^https://github.com/[^/]+/[^/]+/pull/\d+$`.
    - Each `head` must be a 40-character lowercase hex commit SHA.
  - **Composite `done` head:** For multi-PR `done` cards, the hub computes a deterministic 40-char lowercase hex `head` = `sha256(prs.map(p => `${p.repo}:${p.head}`).sort().join('\n')).slice(0, 40)`, stores it on the `done` card as `card.head`, and returns `{"id":"<id>","kind":"done","head":"<40-hex>"}` from `card.js` so the lead can pass `head` directly to the `check` card.
- **PR readiness gate (`viewer/app/pr-gate.js`, `viewer/app/cards.js`):**
  - On a multi-PR `done` card, the hub runs `checkPr` for every entry in `prs` against that repo's `default_branch` and `thread.branch` (checking `headRefOid === entry.head` or merged, and PR merged or ready). If any entry fails, the card is refused with `422` naming `<repo>: <reason>`.
- **Ordered auto-merge (`viewer/app/auto-merge.js`):**
  - Existing gates apply unchanged (auto-merge enabled, every `done` card verified on `full` verification, `check` card accepted).
  - For a multi-PR `done` card:
    1. Re-check GitHub readiness for **all** unmerged entries in `done.prs` at their exact `head` SHAs before merging any of them. If any entry is not ready (or moved), merge nothing, record the attempt, and post the "Not merged automatically" `needs` card naming the blocking repo(s) and reason.
    2. Merge unmerged entries sequentially in `done.prs` order, passing each entry's exact `head` SHA to GitHub's REST merge endpoint.
    3. If merging entry `k` fails, stop immediately without merging `k+1..n`, record which repos merged and which failed, and post a "Not merged automatically" `needs` card listing the already-merged PRs and the failing repo/reason.
    4. When `auto_merge_delete_branch` is on, delete each merged PR's remote branch (`wc/<thread-id>`) in that repo.
- **`merged` card & waiting stubs (`viewer/app/threads.js`):**
  - A multi-repo thread's `merged` card is posted once **every** PR in the latest `done.prs` is merged (and lists all PRs / uses the primary repo's PR URL as `pr_url` plus `prs` array).
  - `createStub` on a multi-repo thread inherits `project: parent.project`, `machine: parent.machine`, and snapshots the current `multi_repo` definition (falling back to `parent.multi_repo` if the group was deleted).
  - `pollWaiting` for a `depends_on_parent: true` stub whose parent is multi-repo checks that **every** PR in the parent's latest `done.prs` is merged (running `gh pr view` or `gh pr list --head <parent.branch> --state merged` per changed repo path) before unblocking the stub.
- **Non-goal enforcement (`permit`):**
  - Posting a `permit` card on a multi-repo thread is refused (`422`: `"permit is only supported on single-repo threads"`).

### 4. Project lead, Project tools/keys, Try, Handoff, Assistant, and Peers

- **Project lead (`viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js`, `machine/lib/project-lead.js`):**
  - Keyed by `(machine, "multi:" + id)`.
  - Machine creates a read-only workspace `<stateDir>/worktrees/multi-<id>/project-lead-<threadId>/` containing a sparse clone (excluding harness config paths as today) for each member repo at `<workspace>/<alias>/`.
  - `refresh` updates all member repo clones sequentially and returns `{ ok: true, commits: { [alias]: sha } }` (if a repo fails, reports the alias and error).
  - `project-lead-actions.js` allows threads matching `(machine, "multi:" + id)` and `start` creates a new multi-repo thread in that project.
- **Project tools & keys (`viewer/app/routes.js`, `machine/lib/project-tools.js`, `machine/service.js`, `viewer/pages/project-tools.js`):**
  - Tools and keys remain stored per git repo (`.mcp.json`, `.wheelchair/tools/`, git-common-dir key store).
  - On a multi-repo project's Settings tab, a member-repo selector picks which repo's tools/keys are displayed and edited using the existing per-repo routes with that repo's `path`.
  - When launching a tool-bearing session in a multi-repo thread, machine loads tools/keys across all `multi_repo.repos` in order. If two repos declare the same MCP server name, the first wins and the duplicate is skipped and recorded in `project_tools.problems` (naming both repo aliases and the colliding server name) so the user sees it in the "Project tools problem" card.
- **Try (`machine/lib/try.js`, `viewer/app/routes.js`):**
  - For a multi-repo thread, Try determines which member repos have commits on `wc/<thread-id>`, verifies **every** such repo's main checkout is clean before switching any of them (refusing with the dirty repo alias(es) if not), then switches all of them together and records a multi-repo Try state so restoring returns every switched repo to its previous ref.
- **Handoff (`viewer/app/handoff.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`):**
  - Single-repo handoff is unchanged. Exporting a multi-repo thread returns `422` (`"Handoff is not supported for multi-repo threads yet"`), and the Thread page disables/hides Export on multi-repo threads with that reason.
- **Personal assistant & peers (`viewer/app/assistant-actions.js`, `viewer/app/peers.js`):**
  - `assistant projects` returns multi-repo projects alongside single-repo projects (`{ id, name, project: "multi:<id>", multi_repo: true, primary, repos }`), and `assistant start --project multi:<id> --machine <name>` creates a multi-repo thread.
  - `peers.js` matches `sameProject` by equal `(machine, project)` (including `"multi:<id>"`).

### 5. UI (`viewer/pages/projects.html`, `projects.js`, `threads.html`, `threads.js`, `thread.html`, `thread.js`, `project-tools.js`)

- Implement the visual layouts and states shown in the three agreed mockups (`mockup-projects-multi-repo.html`, `mockup-create-multi-repo-modal.html`, `mockup-done-card-multi-pr.html`):
  - **Projects page:** Lists multi-repo projects alongside single-repo projects with a repo-count pill; selecting one shows its member repos (with Primary badge), Work tab threads, and Edit/Manage repos/Delete group controls; includes "New multi-repo project" button opening the creation sheet (name, machine, manual repo picker, "Scan folder" shortcut, primary radio/badge).
  - **New thread modal:** Offers multi-repo projects alongside single-repo projects (with repo-count badge).
  - **Threads list:** Groups multi-repo threads under the project's name and pins its Project Lead row.
  - **Thread page:** Shows the multi-repo project name and member repo chips in the header; renders multi-PR `done` cards with ordered PR rows (repo label, PR link, order/status badge), "What you can do now", and "Left as is".

### 6. Protocol & router updates (`protocol/app/`, `viewer/AGENTS.md`, `machine/AGENTS.md`)

- Update `protocol/app/lead.md`, `sub-lead.md`, `worker.md`, `verifier.md`, `project-lead.md`, `cards.md`, `cards-lead.md`, and `repo-law.md` to document:
  - Multi-repo workspace layout (`<workspace>/<alias>/`), primary repo for `docs/plans/` and `docs/maps/`, and per-repo `CONTRIBUTING.md` law.
  - `wc.js git --repo <alias>` requirement on multi-repo threads.
  - Pushing and opening PRs only for changed repos, posting `done` with `prs: [{ repo, pr_url, head }]` in desired merge order, and using the `head` returned in `card.js`'s `done` receipt for the `check` card.
  - Multi-repo `project-lead` workspace and `refresh`.
- Update `viewer/AGENTS.md` and `machine/AGENTS.md` for any new helper files or changed ownership per `CONTRIBUTING.md`.

### 7. Non-goals

- Combining repositories into a monorepo or altering on-disk repository structure.
- Spanning a single thread across multiple machines.
- Multi-repo `permit` (fixing someone else's pull request).
- Multi-repo thread handoff (export/import).

### 8. Targeted validation commands

- `node --test viewer/test/multi-repo-projects.test.js`
- `node --test machine/test/multi-repo-workspace.test.js`
- `node --test viewer/test/protocol-rules.test.js`
- `npx --prefix viewer playwright test viewer/test/app-multi-repo.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** pending launch.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-29: `IDEA.md` confirmed; `PLAN.md` created; overlap check via `wc.js session leads` found no overlapping threads (`494e1f67881f` is Antigravity aside support).
- 2026-11-29: All open questions and mockups settled; second overlap check via `wc.js session leads` found no overlapping threads (`aac67062aeef` graph layout, `494e1f67881f` Antigravity asides). Set `status: ready-for-review` and launched Round 1 review.
