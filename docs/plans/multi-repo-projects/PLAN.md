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
| 10 | Try on a multi-repo thread switches every changed repo in the project to its thread branch together (checking cleanliness on all of them first) and restores them together | Keeps Try safe and atomic across repos (superseded by #13) | defaulted |
| 11 | Thread handoff (export/import) stays single-repo for now; exporting a multi-repo thread is refused with a plain message | User chose "Keep handoff single-repo for now" to keep scope focused and reliable | user |
| 12 | Agreed to all three UI mockups: `mockup-projects-multi-repo.html`, `mockup-create-multi-repo-modal.html`, and `mockup-done-card-multi-pr.html` | User pressed "Agree to all three mockups" | user |
| 13 | Supersedes #10: Try stays single-repo for now; calling Try on a multi-repo thread is refused with a clear 422 message | `IDEA.md` does not ask for multi-repo Try, and refusing it cleanly avoids complex multi-repo detached-tip and rollback state | review-round-1 |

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
  - `repos` must have at least 2 entries. Each `path` is normalized (`normalizeProjectPath`) and verified by the target machine (`POST /v1/projects/validate-multi`) to exist, contain `.git` (`hasGit` in `machine/lib/projects.js`), have a unique `git rev-parse --git-common-dir` realpath (rejecting two worktrees/checkouts of the same local repo), and have a unique normalized GitHub `remote.origin.url` slug (`owner/repo`, case-insensitive, whenever an `origin` remote is configured, rejecting two clones of the same GitHub repo).
  - Each `alias` must match `/^[a-zA-Z0-9._-]+$/`, length 1–64, not `.` or `..`, and be unique within the project (case-insensitive). When omitted on input, default to `path.basename(path)` sanitized to allowed chars, appending `-2`, `-3`, ... on collision.
  - `primary` must match one entry's `alias` (defaults to `repos[0].alias` on create). Removing the current primary repo is refused (`400`) unless the update simultaneously sets `primary` to a remaining repo's alias.
- **Hub routes (`viewer/app/routes.js`):**
  - `GET /wheelchair/api/multi-repo-projects` (and included in `GET /wheelchair/api/projects` / `GET /wheelchair/api/settings` snapshots): returns `multi_repo_projects` alongside single-repo projects.
  - `POST /wheelchair/api/multi-repo-projects`: validates inputs + calls machine to validate member repos, generates `id`, persists in `settings.json`, returns `201 { project }`.
  - `PUT /wheelchair/api/multi-repo-projects/:id`: updates `name`, `repos`, and/or `primary` (machine is immutable); validates all rules above; persists and returns `200 { project }`.
  - `DELETE /wheelchair/api/multi-repo-projects/:id`: removes the group from `settings.multi_repo_projects` and stops its project lead session if live; never deletes git repos on disk or existing threads. Existing threads keep their `thread.multi_repo` snapshot.
  - `POST /wheelchair/api/multi-repo-projects/scan`: takes `{ machine, folder }`, forwards to a machine route (`POST /v1/projects/scan-folder`) that runs `scanProjects` in `machine/lib/projects.js` under `folder`, and returns `{ repos: [{ alias, path }] }`.
- **Thread creation (`viewer/app/threads.js`):**
  - When `POST /wheelchair/api/threads` receives `project: "multi:<id>"`, the hub looks up `id` in `settings.multi_repo_projects` (refusing `404` if missing or `400` if `machine` does not match), skips the single-repo `.git` check on `"multi:<id>"` (instead validating member repos on the machine), and snapshots `thread.multi_repo = { id, name, primary, repos: repos.map(r => ({ alias: r.alias, path: r.path, default_branch: null, worktree: null, origin_slug: null })) }` onto the thread record.
  - Existing threads are insulated from later edits/deletions of the multi-repo project definition because they use their `thread.multi_repo` snapshot.

### 2. Machine workspace, worktrees, restarts, git boundary, and archive (`machine/service.js`, `viewer/app/sessions.js`, `viewer/app/wc.js`)

- **Workspace layout & creation rollback:**
  - Single-repo threads keep `<stateDir>/worktrees/<project>/<branch>` unchanged.
  - Multi-repo threads send `multi_repo: { id, primary, repos: [{ alias, path }] }` on session start (`viewer/app/sessions.js`).
  - Workspace roots:
    - Shared thread workspace (lead, mapper, designer, reviewer, sub-lead): `<stateDir>/workspaces/<thread-id>/`
    - Worker workspace: `<stateDir>/workspaces/<thread-id>-w<n>/` (each repo on branch `wc-<thread-id>-w<n>` cut from `wc/<thread-id>`)
    - Verifier workspace: `<stateDir>/workspaces/<thread-id>-<sessionName>/` (each repo detached at `wc/<thread-id>` / `verify_ref`)
  - Inside `<workspace>/`, for each `{ alias, path }` in `multi_repo.repos`, machine runs worktree creation under `inRepoQueue(path)` placing the worktree at `<workspace>/<alias>/` (linking `node_modules` and writing git excludes as single-repo worktrees do), recording `origin_slug` (normalized `owner/repo` from `remote.origin.url`, or `null` if absent).
  - **Rollback & retry safety:** Track every worktree directory and every branch ref newly created during a workspace setup attempt. If any repo fails mid-setup, remove every worktree created so far in that attempt, delete only the branch refs newly created by that attempt (`git branch -D`), remove the empty workspace directory, and return an error naming the failing repo alias. On retry, if a target branch already exists with no attached worktree, attach it (`git worktree add <dir> <branch>`) instead of failing `-b`.
- **Workspace reuse, restarts, replacements, and snapshot updates:**
  - **First lead start (`!thread.worktree`):** Creates the shared thread workspace, records `session.worktree = workspace` and `session.repos = { [alias]: { path, worktree, branch, default_branch, origin_slug } }`, and returns `{ worktree: workspace, repos: session.repos, primary_worktree }`. Hub persists `thread.worktree = workspace`, updates each member's `worktree`, `default_branch`, and `origin_slug` on `thread.multi_repo.repos`, and sets `thread.default_branch = session.repos[primary].default_branch`.
  - **Restarted lead, mapper, designer, reviewer, or sub-lead (`input.worktree` present for shared workspace):** Machine verifies `<input.worktree>/<alias>/` exists for every member in `input.multi_repo.repos` (creating any missing worktree if needed), rebuilds `session.repos` from those member checkouts, and returns it. Hub does **not** overwrite `thread.worktree` or `thread.multi_repo` from non-lead starts.
  - **Replacement worker (`--replaces <deadWorker>`):** Machine reuses the dead worker's `<workspace>` directory and existing per-repo worktrees/branches (`wc-<thread-id>-w<n>`), rebuilding `session.repos` from them (creating any missing member worktree if needed).
  - **Worker and verifier starts:** Receipts NEVER overwrite `thread.worktree`, `thread.default_branch`, or `thread.multi_repo.repos`.
  - Agent sessions launch with `cwd = workspace` so sibling repos sit at `./<alias>/`.
- **Git write boundary (`viewer/app/wc.js`, `machine/service.js`):**
  - `wc.js git` accepts `--repo <alias>` (for `fetch`, `commit`, `merge`, `cherry-pick`, `revert`, `push`, `pr`) and sends `repo` in `POST /v1/agent/git`.
  - Single-repo session: `repo` must be omitted (passing `repo` returns `400`: `"--repo is only used in multi-repo threads"`), using `session.worktree` as today.
  - Multi-repo session: `repo` is required (omitting it returns `400`: `"multi-repo thread requires --repo <alias>"`). Machine resolves `session.repos[repo]` strictly from the authenticated session's recorded map (never accepting raw paths), refuses unknown aliases (`400`), runs git/gh with `cwd = session.repos[repo].worktree`, and validates `--paths` stay inside that repo's worktree.
- **Worker worktree removal (`worktree-remove`, `machine/service.js:1815`):**
  - For a multi-repo worker session, `worktree-remove` iterates every member in `session.repos`: checks that the worker branch is merged into `thread.branch` (refusing if any member has unmerged commits unless forced), removes each merged worktree and its worker branch, removes any cleaned member from `session.repos`, removes the parent workspace directory once empty, and marks the worker session removed **only** after every member repo is cleaned up. If cleanup stops partway (e.g., one repo fails or is unmerged), remaining entries stay in `session.repos` so retrying `worktree-remove` completes cleanly.
- **Plan discovery, document reads, and archived reads (`viewer/app/views.js`, `viewer/app/documents.js`, `viewer/app/remote-plan.js`, `viewer/app/cards.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`):**
  - Shared helper `primaryRepo(thread)` returns `{ path, worktree, default_branch }` (single-repo: `thread.project`, `thread.worktree`, `thread.default_branch`; multi-repo: the `thread.multi_repo.repos` entry matching `thread.multi_repo.primary`).
  - Live plan discovery (`views.js`), lead-start plan registration (`sessions.js:476`), `MAP.md`/`IDEA.md`/`PLAN.md` reads (`documents.js`, `remote-plan.js`), `artifact`/`diagram`/`image.mockup` path resolution (`cards.js`), and **archived** document/diagram/mockup reads (`threads.js:297,316,331`) all route through `primaryRepo(thread)` (reading from `primaryRepo(thread).path` on `thread.machine` on `thread.branch` / `origin/<thread.branch>` after archive, never passing `"multi:<id>"` to local Git).
- **Archive (`machine/service.js:1538-1575`):**
  - Archiving a multi-repo thread sweeps every member worktree in every session's `session.repos`: commits dirty tracked/untracked work as `WIP: archived` per repo where possible, removes clean worktrees (keeping any mid-rebase or failed-WIP worktree), and removes empty parent workspace directories.
  - Session ownership retention checks whether **any** member worktree path in `session.repos` was kept on disk; if so, keeps the session record with the remaining member entries so a later archive retries them.

### 3. Multi-PR `done` card, PR gate, ordered auto-merge, `check` card, `merged` card, and stubs (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/pr-gate.js`, `viewer/app/auto-merge.js`, `viewer/app/threads.js`)

- **`done` card contract:**
  - Single-repo thread: unchanged (`pr_url` and `head` required; `prs` forbidden).
  - Multi-repo thread: `prs` required (non-empty array of `{ repo, pr_url, head }`, ordered by desired merge order; top-level `pr_url` and `head` forbidden). Validation:
    - Each `repo` must match an alias in `thread.multi_repo.repos`; no duplicate `repo` aliases or duplicate `pr_url`s.
    - Each `pr_url` must match `^https://github.com/([^/]+/[^/]+)/pull/\d+$`.
    - Each `head` must be a 40-character lowercase hex commit SHA.
  - **Order- and URL-bound composite `done` head:** Hub computes `head = sha256(prs.map(p => `${p.repo}\t${p.pr_url}\t${p.head}`).join('\n')).slice(0, 40)` (preserving declared merge order and PR URLs so reposting in a new order or with a replacement PR produces a new `head`), stores it as `card.head`, and returns `{"id":"<id>","kind":"done","head":"<40-hex>"}` from `card.js` for the lead to pass to the `check` card.
- **PR readiness gate (`viewer/app/pr-gate.js`, `viewer/app/cards.js`):**
  - For every entry in `done.prs`:
    1. Verify `<owner>/<repo>` extracted from `entry.pr_url` matches `member.origin_slug` (case-insensitive; refused `422` if mismatched or `origin_slug` is absent).
    2. Run `checkPr` against `entry.pr_url`, verifying `headRefName === thread.branch`, `baseRefName === member.default_branch`, `headRefOid === entry.head` (or merged), and state is merged or ready.
  - When `thread.machine` is reachable, query changed member repos (repos with commits on `thread.branch` ahead of `member.default_branch`) via a machine helper route (`POST /v1/threads/changed-repos`) and refuse `done` (`422`) if any changed member repo is omitted from `done.prs`.
- **Ordered auto-merge & restart recovery (`viewer/app/auto-merge.js`, `viewer/app/hub.js`):**
  - Existing gates apply unchanged (auto-merge enabled, every `done` card verified on `full` verification, `check` card accepted).
  - For a multi-PR `done` card:
    1. Re-check GitHub readiness for **all** unmerged entries in `done.prs` at their exact `head` SHAs before merging any. If any entry is not ready or moved, merge nothing, persist `status: 'failed'`, and post the "Not merged automatically" `needs` card naming the blocking repo(s) and reason.
    2. Persist the attempt record with `status: 'running'`, `merged: []`, `prs: done.prs`, then merge unmerged entries sequentially in `done.prs` order using exact-head `sha` merge, persisting `merged` after **each** individual PR merge.
    3. If merging entry `k` fails, stop immediately without merging `k+1..n`, persist `status: 'failed'` with `merged` and `failed: { repo, reason }`, and post a "Not merged automatically" `needs` card listing already-merged PRs and the failing repo/reason.
    4. When `auto_merge_delete_branch` is on, delete each merged PR's remote branch (`wc/<thread-id>`).
    5. **Hub restart recovery (`hub.js` startup):** Scan for any multi-PR auto-merge attempt left in `status: 'running'`. Re-query GitHub for each PR in `attempt.prs`, update `attempt.merged` for any already merged, and either resume sequential exact-head merging for remaining PRs (if all remaining are ready at exact `head`) or mark `failed` and post the "Not merged automatically" `needs` card naming merged vs remaining/failed PRs.
- **`merged` card & waiting stubs (`viewer/app/threads.js`):**
  - A multi-repo thread's `merged` card posts once **every** PR in the latest `done.prs` is merged. Its `pr_url` is the primary repo's PR URL if present in `done.prs`, otherwise `done.prs[0].pr_url`, and it also stores the full `prs` array.
  - `createStub` on a multi-repo thread inherits `project: parent.project` and `machine: parent.machine`:
    - If `depends_on_parent: true`, inherits `parent.multi_repo` (preserving every repo/alias the parent touched even if the group was later edited or deleted).
    - If `depends_on_parent: false`, snapshots the current `settings.multi_repo_projects` definition if it still exists (falling back to `parent.multi_repo`).
  - Multi-repo stub `commits` entries are repo-qualified as `<alias>:<40-hex>` (validated against the stub's `multi_repo.repos`; single-repo stubs keep bare `<40-hex>`).
  - `pollWaiting` for a `depends_on_parent: true` stub whose parent is multi-repo polls each exact `pr_url` in the parent's latest `done.prs` via `gh pr view <pr_url> --json state` (requiring no local repo `cwd` on the hub and never matching stale historical merged PRs on the branch), unblocking only when every PR has `state === "MERGED"`.
- **Non-goal enforcement (`permit`):**
  - Posting a `permit` card on a multi-repo thread is refused (`422`: `"permit is only supported on single-repo threads"`).

### 4. Project lead, Project tools/keys, Try, Handoff, Assistant, and Peers

- **Project lead (`viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js`, `machine/lib/project-lead.js`):**
  - Keyed by `(machine, "multi:" + id)`.
  - Admission guard: `viewer/app/project-lead.js` refuses opening, creating, or refreshing a project lead for `"multi:<id>"` when `id` is not in `settings.multi_repo_projects` (preventing deleted groups from being reopened via surviving threads).
  - Machine creates a read-only workspace `<stateDir>/worktrees/multi-<id>/project-lead-<threadId>/` containing a sparse clone (excluding harness config paths) for each member repo at `<workspace>/<alias>/`.
  - `refresh` reconciles the workspace against the current `multi_repo_projects` member list: verifies each `<alias>` clone's `origin` URL matches the current member `path` (removing and re-cloning if it points to a different repo), adds clones for new aliases, removes folders for removed aliases, refreshes all clones, and returns `{ ok: true, commits: { [alias]: sha } }`.
  - `project-lead-actions.js` matches threads with `(machine, "multi:" + id)` and `start` creates a new multi-repo thread in that group.
- **Project tools & keys (`viewer/app/routes.js`, `machine/lib/project-tools.js`, `machine/service.js`, `viewer/pages/project-tools.js`):**
  - Tools and keys remain stored per git repo (`.mcp.json`, `.wheelchair/tools/`, git-common-dir key store).
  - On a multi-repo project's Settings tab, a member-repo selector picks which repo's tools/keys are displayed and edited via existing per-repo routes with that repo's `path`.
  - When launching a tool-bearing session in a multi-repo thread, machine loads tools/keys per member repo in `multi_repo.repos` order, keeping **each** loaded tool bound to its own source repo's `worktree` (for `cwd`) and its own source repo's git-common-dir (for key lookup), so two distinct servers in different repos can use the same key/env name without cross-repo credential leaks. If two repos declare the same MCP server name, the first wins and the duplicate is skipped and recorded in `project_tools.problems` (naming both repo aliases and the colliding server name).
- **Try (`machine/lib/try.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`):**
  - Single-repo Try is unchanged. On a multi-repo thread, Try routes return `422` (`"Try is not supported for multi-repo threads yet"`), and the Thread page hides/disables Try with that reason.
- **Handoff (`viewer/app/handoff.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`):**
  - Single-repo handoff is unchanged. Exporting a multi-repo thread returns `422` (`"Handoff is not supported for multi-repo threads yet"`), and the Thread page hides/disables Export with that reason.
- **Personal assistant & peers (`viewer/app/assistant-actions.js`, `viewer/app/peers.js`):**
  - `assistant projects` returns multi-repo projects alongside single-repo projects (`{ id, name, project: "multi:<id>", multi_repo: true, primary, repos }`), and `assistant start --project multi:<id> --machine <name>` creates a multi-repo thread.
  - `peers.js` matches `sameProject` by equal `(machine, project)` (including `"multi:<id>"`).

### 5. UI (`viewer/pages/projects.html`, `projects.js`, `threads.html`, `threads.js`, `thread.html`, `thread.js`, `project-tools.js`)

- Implement the visual layouts and states shown in the three agreed mockups (`mockup-projects-multi-repo.html`, `mockup-create-multi-repo-modal.html`, `mockup-done-card-multi-pr.html`):
  - **Projects page:** Lists multi-repo projects alongside single-repo projects with a repo-count pill; selecting one shows its member repos (with Primary badge), Work tab threads, and Edit/Manage repos/Delete group controls; includes "New multi-repo project" button opening the creation sheet (name, machine, manual repo picker, "Scan folder" shortcut, primary selector).
  - **New thread modal:** Offers multi-repo projects alongside single-repo projects (with repo-count badge).
  - **Threads list:** Groups multi-repo threads under the project's name and pins its Project Lead row.
  - **Thread page:** Shows the multi-repo project name and member repo chips in the header; renders multi-PR `done` cards with ordered PR rows (repo label, PR link, order/status badge), "What you can do now", and "Left as is".

### 6. Protocol & router updates (`protocol/app/`, `viewer/AGENTS.md`, `machine/AGENTS.md`)

- Update `protocol/app/lead.md`, `sub-lead.md`, `worker.md`, `verifier.md`, `mapper.md`, `project-lead.md`, `cards.md`, `cards-lead.md`, and `repo-law.md` to document:
  - Multi-repo workspace layout (`<workspace>/<alias>/`), primary repo for `docs/plans/` and `docs/maps/`, and per-repo `CONTRIBUTING.md` law.
  - `wc.js git --repo <alias>` requirement on multi-repo threads (including mapper fetching every member repo and committing maps in the primary repo).
  - Multi-repo worker `result` card `commits: { [alias]: sha }` field and sub-lead merging every ahead repo branch (`wc.js git merge --repo <alias> <worker-branch>`) before `worktree-remove`.
  - Multi-repo verification: verifier reports `COMMITS: <alias>=<sha>, ...` for all member repos; each changed repo uses its own comparison/picker base and (on `full` verification, if its own `AGENTS.md` has `Test picker and full run`) its own pre-push full run `<log-dir>/<alias>/summary.txt`; `verified: true` (on `full`) or `verification: 'quick'` (on `quick`) holds only when every entry in `done.prs` matches its verified commit (allowing only `docs/plans/` diff in the primary repo), every omitted member repo has zero commits ahead of its default branch, and no surviving gap was pushed as-is.
  - Pushing and opening PRs only for changed repos, posting `done` with `prs: [{ repo, pr_url, head }]` in desired merge order, and passing the `head` returned in `card.js`'s `done` receipt to the `check` card.
  - Multi-repo `project-lead` workspace and `refresh`.
- Update `viewer/AGENTS.md` and `machine/AGENTS.md` for any new helper files or changed ownership per `CONTRIBUTING.md`.

### 7. Non-goals

- Combining repositories into a monorepo or altering on-disk repository structure.
- Spanning a single thread across multiple machines.
- Multi-repo `permit` (fixing someone else's pull request).
- Multi-repo Try and multi-repo thread handoff (export/import).

### 8. Targeted validation commands

- `node --test viewer/test/multi-repo-projects.test.js`
- `node --test machine/test/multi-repo-workspace.test.js`
- `node --test viewer/test/protocol-rules.test.js`
- `npm --prefix viewer run test:browser -- app-multi-repo.spec.js`
- Manual protocol review per `CONTRIBUTING.md` ensuring each updated role document still produces the exact inputs the next role expects.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Restart/replacement sessions lose `session.repos` map (`machine/service.js:664-675`) | upheld | Added explicit restart and replacement-worker workspace reuse + `session.repos` rebuild rules in Spec §2 |
| intent | major | Multi-repo verification, full-run, `verified: true`, and `verification: quick` rules unspecified (`verifier.md:44-50`, `cards-lead.md:135-137`) | upheld | Specified per-repo `COMMITS:` line, per-repo comparison/picker bases and full runs, and exact-head `verified`/`quick` rules in Spec §6 |
| intent | major | Repo law: `npx --prefix viewer playwright test ...` misses `viewer/playwright.config.js` and Firefox (`viewer/package.json:8`, `CONTRIBUTING.md`) | upheld | Changed Spec §8 browser command to `npm --prefix viewer run test:browser -- app-multi-repo.spec.js` |
| intent | minor | Simpler shape: refuse Try on multi-repo threads like handoff since `IDEA.md` never asks for Try | upheld | Cut multi-repo Try (Decision #13 superseding #10); refuse with 422 in Spec §4 & §7 |
| intent | minor | `merged` card `pr_url` needs fallback when primary repo has no PR | upheld | Specified primary PR URL if present else `done.prs[0].pr_url` in Spec §3 |
| mechanics | blocking | Project admission allows duplicate git-common-dir or duplicate GitHub `origin` slug across members | upheld | Added git-common-dir and `origin` slug uniqueness checks to machine validation in Spec §1 |
| mechanics | blocking | Workspace rollback removes worktrees but leaves newly created branches, breaking retry | upheld | Track newly created branches in rollback (`git branch -D`) and reuse detached branches safely on retry in Spec §2 |
| mechanics | major | Define workspace reuse vs thread snapshot updates for restarts, replacements, workers, and verifiers | upheld | Specified all four session-start cases and immutable thread snapshot for worker/verifier starts in Spec §2 |
| mechanics | blocking | `worktree-remove` omitted from multi-repo git contract (`sub-lead.md:198`, `machine/service.js:1815`) | upheld | Added multi-repo `worktree-remove` per-member merge check and retryable cleanup in Spec §2 |
| mechanics | major | Archive session retention compares kept member path to parent `session.worktree` (`machine/service.js:1547,1572`) | upheld | Retain session record with remaining `session.repos` whenever any member worktree is kept on disk in Spec §2 |
| mechanics | major | Primary-repo routing must cover archived docs/diagrams/mockups and lead-start plan registration | upheld | Routed archived reads (via `primaryRepo(thread).path` on `thread.machine`) and lead-start registration through `primaryRepo(thread)` in Spec §2 |
| mechanics | blocking | Worker `result` has single `commit`; sub-lead needs repo-qualified commits and multi-repo acceptance rule | upheld | Added `result.commits` map and per-repo sub-lead merge rule before `worktree-remove` in Spec §6 |
| mechanics | major | Full verification needs per-repo commit record and evidence before marking multi-PR `done` verified | upheld | Specified `COMMITS:` line, per-repo `<log-dir>/<alias>/summary.txt`, and exact-head check across all repos in Spec §6 |
| mechanics | blocking | Composite `done` head discards merge order and PR URLs, colliding on reordered/replaced PRs | upheld | Bound composite `done` head to ordered `(repo, pr_url, head)` tuples in Spec §3 |
| mechanics | major | PR gate does not bind `pr_url` `owner/repo` to member alias or check omitted changed repos | upheld | Captured `origin_slug` per member repo, validated `pr_url` match in `pr-gate.js`, and added machine changed-repo coverage check in Spec §3 |
| mechanics | major | Ordered auto-merge lacks restart recovery between PRs (`auto-merge.js:31,45,101`, `hub.js:121`) | upheld | Persisted `merged` after each PR merge and added hub startup reconciliation in Spec §3 |
| mechanics | major | Waiting-stub `pollWaiting` uses local repo paths and branch lookup instead of exact `done.prs` URLs | upheld | Switched `pollWaiting` to poll exact `pr_url`s from parent's latest `done.prs` via `gh pr view` in Spec §3 |
| mechanics | major | Dependent stub snapshots edited group instead of parent repos, and `commits` lacks repo qualifier | upheld | `depends_on_parent: true` inherits `parent.multi_repo`; multi-repo stub `commits` use `<alias>:<sha>` in Spec §3 |
| mechanics | major | Multi-repo Try lacks rollback/recovery and hits git branch-in-worktree refusal | upheld | Cut multi-repo Try (Decision #13); refuse Try on multi-repo threads with 422 in Spec §4 & §7 |
| mechanics | major | Project-lead clones need origin reconciliation on membership edit and admission guard on deleted group | upheld | Added origin/alias reconciliation on `refresh` and deleted-group refusal in `project-lead.js` in Spec §4 |
| mechanics | major | Merged project tools need per-source-repo `cwd` and key lookup binding (`machine/service.js:1019-1048`) | upheld | Bound each merged tool to its source repo worktree `cwd` and git-common-dir key store in Spec §4 |
| mechanics | minor | `merged` card `pr_url` when primary repo is unchanged | upheld | Fallback to `done.prs[0].pr_url` in Spec §3 |
| mechanics | minor | Mapper's bare `wc.js git fetch`/`commit` omitted from §6 protocol updates (`mapper.md:34,70`) | upheld | Added `protocol/app/mapper.md` to Spec §6 |
| mechanics | minor | Playwright command in §8 misses `viewer/playwright.config.js`; add protocol role-to-role check | upheld | Updated Spec §8 to `npm --prefix viewer run test:browser -- app-multi-repo.spec.js` and added manual protocol review item |

### Round 2 — 2026-11-29

**Lanes:** pending launch.

**Changed since Round 1:**
- Spec §1: added git-common-dir and GitHub `origin` slug uniqueness validation across member repos.
- Spec §2: added workspace branch rollback/retry safety; explicit restart/replacement/worker/verifier workspace reuse & snapshot rules; multi-repo `worktree-remove`; archive per-member retention; archived doc/artifact and lead-start plan routing through `primaryRepo(thread)`.
- Spec §3: bound composite `done` head to ordered `(repo, pr_url, head)`; bound `pr-gate.js` to `origin_slug` + changed-repo coverage check; added per-PR persisted auto-merge progress + hub startup recovery; `merged` card `pr_url` fallback; waiting-stub polling by exact `done.prs` URLs; `depends_on_parent` snapshot inheritance + `<alias>:<sha>` stub commits.
- Spec §4 & §7 (Decision #13): cut multi-repo Try (refused with 422 like Handoff); added project-lead clone origin/alias reconciliation and deleted-group guard; bound each merged project tool to its source repo `cwd` and key store.
- Spec §6: added `protocol/app/mapper.md`, multi-repo worker `result.commits` + sub-lead acceptance rule, and full per-repo verifier `COMMITS:` / picker / full-run / `verified` / `quick` rules.
- Spec §8: fixed Playwright command to `npm --prefix viewer run test:browser -- app-multi-repo.spec.js` and added protocol role-to-role review check.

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
- 2026-11-29: Triaged Round 1 (24 findings, all upheld; cut multi-repo Try via Decision #13), updated Spec, and launched Round 2 review.
