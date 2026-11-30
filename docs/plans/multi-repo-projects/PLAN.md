---
slug: multi-repo-projects
status: verifying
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
| 9 | Project tools and keys remain stored per git repo (`.mcp.json`, `.wheelchair/tools/`, per-repo key store); the multi-repo project's Settings tab lets the user pick a member repo to edit its tools/keys, and a multi-repo thread merges tools from all member repos (superseded in part by #15) | Avoids inventing a second non-git tool storage layer | defaulted |
| 10 | Try on a multi-repo thread switches every changed repo in the project to its thread branch together (checking cleanliness on all of them first) and restores them together | Keeps Try safe and atomic across repos (superseded by #13) | defaulted |
| 11 | Thread handoff (export/import) stays single-repo for now; exporting a multi-repo thread is refused with a plain message | User chose "Keep handoff single-repo for now" to keep scope focused and reliable | user |
| 12 | Agreed to all three UI mockups: `mockup-projects-multi-repo.html`, `mockup-create-multi-repo-modal.html`, and `mockup-done-card-multi-pr.html` | User pressed "Agree to all three mockups" | user |
| 13 | Supersedes #10: Try stays single-repo for now; calling Try on a multi-repo thread is refused with a clear 422 message | `IDEA.md` does not ask for multi-repo Try, and refusing it cleanly avoids complex multi-repo detached-tip and rollback state | review-round-1 |
| 14 | Windows bridge (`wc.js win` and `Runs on Windows` tools) is scoped out for multi-repo threads (refused/skipped cleanly) | Windows bridge assumes a single Git worktree and single Windows copy; not requested in `IDEA.md` | review-round-2 |
| 15 | Supersedes #9's cross-repo tool merging: multi-repo sessions load project tools and keys from the primary repo only (and report any skipped secondary repo that defines `.mcp.json` or `.wheelchair/tools/` in `project_tools.problems`) | `IDEA.md` does not ask for cross-repo tool merging; loading from the primary repo eliminates multi-repo env/key isolation complexity and keeps `sharedTools` single-worktree | review-round-3 |
| 16 | Supersedes #9/#15's Settings tab note: the multi-repo Projects Settings tab displays and edits only the primary repo's tools and keys (with a plain note that secondary repos' tools are not loaded) | Avoids offering UI edits for secondary-repo tools that never load under #15 | review-round-4 |

## Spec

```mermaid
flowchart LR
  A["Group 2+ repos into one project and mark a primary repo"] -->|start thread| B["Create one workspace with a branch worktree per repo"]
  B -->|primary repo| C["Map, plan, and review in the primary repo"]
  C -->|approved| D["Build and verify across all repos together"]
  D -->|verified| E["Push changed repos and open one pull request each"]
  E -->|auto-merge on| F{"Do all pull requests pass checks?"}
  F -->|all ready| G["Merge pull requests in declared order"]
  F -->|any blocked| H["Hold and alert if a check or merge fails"]
```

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
  - `repos` must have at least 2 entries. Each `path` is normalized (`normalizeProjectPath`) and verified by the target machine (`POST /v1/projects/validate-multi`) to:
    1. exist and contain `.git` (`hasGit` in `machine/lib/projects.js`);
    2. have a unique `git rev-parse --git-common-dir` realpath (rejecting two worktrees/checkouts of the same local repo);
    3. have a configured GitHub `remote.origin.url` with an extractable `owner/repo` slug (required so workspace fetch and GitHub PRs work for every member repo), and have a unique normalized `owner/repo` slug (case-insensitive) across all members.
  - Each `alias` must match `/^[a-zA-Z0-9._-]+$/`, length 1–64, not `.` or `..`, and be unique within the project (case-insensitive). When omitted on input, default to `path.basename(path)` sanitized to allowed chars, appending `-2`, `-3`, ... on collision.
  - `primary` must match one entry's `alias` (defaults to `repos[0].alias` on create). Removing the current primary repo is refused (`400`) unless the update simultaneously sets `primary` to a remaining repo's alias.
- **Hub routes (`viewer/app/routes.js`):**
  - `GET /wheelchair/api/multi-repo-projects` (and included in `GET /wheelchair/api/projects` / `GET /wheelchair/api/settings` snapshots): returns `multi_repo_projects` alongside single-repo projects. In `viewer/app/routes.js:336`, exclude `"multi:*"` synthetic keys from `previous` / single-repo folder discovery so deleted multi-repo groups never reappear as selectable folder projects; selectable multi-repo projects come strictly from `settings.multi_repo_projects`. In `knownProjects` (`viewer/app/routes.js:665-695`, `viewer/app/settings.js:450-454`), exclude historical `"multi:*"` keys from `projects.json` and include only current `settings.multi_repo_projects` keys (`"multi:<id>"`)—preserving existing saved template assignments—update `projectLabel` (`viewer/pages/settings.js:1402-1405,1557-1562`) to display `multi_repo_projects[].name` instead of `"multi:<id>"`, and include `projects` / `multi_repo_projects` in the Settings render signature (`viewer/pages/settings.js:163,247`) so live refreshes update scope names and drop deleted groups.
  - `POST /wheelchair/api/multi-repo-projects`: validates inputs + calls machine to validate member repos, generates `id`, persists in `settings.json`, returns `201 { project }`.
  - `PUT /wheelchair/api/multi-repo-projects/:id`: updates `name`, `repos`, and/or `primary` (machine is immutable); validates all rules above; persists and returns `200 { project }`.
  - `DELETE /wheelchair/api/multi-repo-projects/:id`: removes the group from `settings.multi_repo_projects` and stops its project lead session if live (recording `stop_pending` if the machine is offline); never deletes git repos on disk or existing threads. Existing threads keep their `thread.multi_repo` snapshot.
  - `POST /wheelchair/api/multi-repo-projects/scan`: takes `{ machine, folder }`, forwards to a machine route (`POST /v1/projects/scan-folder`) that runs `scanProjects` in `machine/lib/projects.js` under `folder`, and returns `{ repos: [{ alias, path }] }`.
- **Thread creation (`viewer/app/threads.js`):**
  - When `POST /wheelchair/api/threads` receives `project: "multi:<id>"`, the hub looks up `id` in `settings.multi_repo_projects` (refusing `404` if missing or `400` if `machine` does not match), skips the single-repo `.git` check on `"multi:<id>"` (instead validating member repos on the machine), and snapshots `thread.multi_repo = { id, name, primary, repos: repos.map(r => ({ alias: r.alias, path: r.path, default_branch: null, worktree: null, origin_slug: null })) }` onto the thread record.
  - Existing threads are insulated from later edits/deletions of the multi-repo project definition because they use their `thread.multi_repo` snapshot.

### 2. Machine workspace, worktrees, restarts, git boundary, and archive (`machine/service.js`, `viewer/app/sessions.js`, `viewer/app/wc.js`, `viewer/app/hub.js`, `viewer/app/card.js`)

- **Workspace layout & startup rollback:**
  - Single-repo threads keep `<stateDir>/worktrees/<project>/<branch>` unchanged.
  - Multi-repo threads send `project_dir: primaryRepo(thread).path` (an absolute path) and `multi_repo: { id, primary, repos: [{ alias, path }] }` on **both** session start and live account switch (`viewer/app/sessions.js:300-305,685-692`, `machine/service.js:916-921`), so account-limit relaunches pass path validation and preserve `session.repos`.
  - Workspace roots:
    - Shared thread workspace (lead, mapper, designer, reviewer, sub-lead): `<stateDir>/workspaces/<thread-id>/`
    - Worker workspace: `<stateDir>/workspaces/<thread-id>-w<n>/` (each repo on branch `wc-<thread-id>-w<n>` cut from `wc/<thread-id>`)
    - Verifier workspace: `<stateDir>/workspaces/<thread-id>-<sessionName>/` (each repo detached at `wc/<thread-id>` / `verify_ref`)
  - Inside `<workspace>/`, for each `{ alias, path }` in `multi_repo.repos`, machine runs worktree creation under `inRepoQueue(path)` placing the worktree at `<workspace>/<alias>/` (linking `node_modules` and writing git excludes as single-repo worktrees do), recording `origin_slug` (normalized `owner/repo` from `remote.origin.url`).
  - **Full startup rollback & retry safety:** Track every worktree directory and every branch ref newly created during a session start attempt, wrapping the **entire** startup sequence (worktree creation, tool preparation, tmux launch, and cancellation before session registration). If any step fails before the session is registered, remove every worktree created in that attempt, delete only the branch refs newly created by that attempt (`git branch -D`), remove the empty workspace directory, and return the error. On retry, if a target branch already exists with no attached worktree, attach it (`git worktree add <dir> <branch>`) instead of failing `-b`.
- **Workspace reuse, restarts, replacements, and snapshot updates:**
  - **First lead start (`!thread.worktree`):** Creates (or, if `<stateDir>/workspaces/<thread-id>/` already exists from an earlier start whose HTTP reply was lost or whose machine crashed mid-creation, adopts—verifying every member in `multi_repo.repos` exists at `<workspace>/<alias>/` and creating any missing member worktrees before returning) the shared thread workspace, records `session.worktree = workspace`, `session.primary_worktree = session.repos[primary].worktree`, and `session.repos = { [alias]: { path, worktree, branch, default_branch, origin_slug } }`, and returns `{ worktree: workspace, repos: session.repos, primary_worktree }`. Both idempotent `attempt_id` replay (`machine/service.js:839-845`) and a fresh "Restart lead" when `thread.worktree` is still null adopt `<stateDir>/workspaces/<thread-id>/` (running the same member-by-member check) and return `{ worktree, repos, primary_worktree }`—with "Restart lead" first stopping **all** live lead sessions for the thread (`wc-<thread-id>-lead` and numbered `wc-<thread-id>-lead-*`) on the machine (so two leads never share the workspace)—and the hub persists the returned metadata cleanly. Hub persists `thread.worktree = workspace`, `thread.primary_worktree = primary_worktree`, updates each member's `worktree`, `default_branch`, and `origin_slug` on `thread.multi_repo.repos`, and sets `thread.default_branch = session.repos[primary].default_branch`.
  - **Restarted lead, mapper, designer, reviewer, sub-lead, or live account switch (`input.worktree` present for shared workspace):** Machine verifies `<input.worktree>/<alias>/` exists for every member in `input.multi_repo.repos` (creating any missing worktree if needed), rebuilds `session.repos` and `session.primary_worktree` from those member checkouts, and returns them. Hub does **not** overwrite `thread.worktree` or `thread.multi_repo` from non-lead starts.
  - **Replacement worker (`--replaces <deadWorker>`):** Machine reuses the dead worker's `<workspace>` directory and existing per-repo worktrees/branches (`wc-<thread-id>-w<n>`), **transfers** cleanup ownership by setting `created_worktree: false` on the dead original worker record and `created_worktree: true` on the replacement record (preventing cleanup addressed to the dead original from removing active checkouts), and rebuilds `session.repos` from them (creating any missing member worktree if needed).
  - **Worker and verifier starts:** Receipts NEVER overwrite `thread.worktree`, `thread.primary_worktree`, `thread.default_branch`, or `thread.multi_repo.repos`.
  - Agent sessions launch with `cwd = workspace` and `WHEELCHAIR_PRIMARY_WORKTREE = session.primary_worktree` so sibling repos sit at `./<alias>/` and CLI helpers know the primary repo root.
- **Git write & diff boundary (`viewer/app/wc.js`, `machine/service.js`):**
  - `wc.js git` accepts `--repo <alias>` (for `fetch`, `commit`, `merge`, `cherry-pick`, `revert`, `push`, `pr`) and sends `repo` in `POST /v1/agent/git`.
  - Single-repo session: `repo` must be omitted (passing `repo` returns `400`: `"--repo is only used in multi-repo threads"`), using `session.worktree` as today.
  - Multi-repo session: `repo` is required for the per-repo git commands above (omitting it returns `400`: `"multi-repo thread requires --repo <alias>"`), with an explicit exception for workspace-wide `worktree-remove` (which takes no `--repo`). Machine resolves `session.repos[repo]` strictly from the authenticated session's recorded map (never accepting raw paths), refuses unknown aliases (`400`), runs git/gh with `cwd = session.repos[repo].worktree`, and validates `--paths` stay inside that repo's worktree.
  - `wc.js diff size` (`viewer/app/wc.js:145-172`): on a multi-repo session, omitting `--repo` aggregates diff stats and computes the binding band across every member repo in `session.repos` (applying the `docs/plans/` exclusion **only** to the primary repo, qualifying excluded paths as `<alias>/<path>`, and printing a runnable multi-repo scout command using **absolute** member worktree paths `for d in "<abs-worktree-1>" ...; do git -C "$d" diff ...; done` so it works from any subdirectory); passing `--repo <alias>` measures only that member repo.
- **File & image card path boundary (`machine/service.js:431-447,2525-2530`):**
  - Allow `file` and `image` card paths inside any of the authenticated session's recorded member worktrees (`Object.values(session.repos).map(r => r.worktree)`) even though they reside under `<stateDir>/workspaces/`.
- **Worker worktree removal (`worktree-remove`, `machine/service.js:1815-1830`):**
  - On a multi-repo thread, `wc.js git worktree-remove <worker-session>` takes **no** `--repo` flag (workspace-wide) and targets the **current owner** (the replacement worker session name when a worker was replaced, not the dead original). Matching single-repo `removeWorkerWorktree` (`machine/service.js:1815-1830`, which removes worktrees without deleting worker branches), it iterates every member in `session.repos` tracking `worktree_removed` per member: checks merge status of `wc-<thread-id>-w<n>` against the caller's member `HEAD` (`machine/service.js:1825`, refusing if any member has unmerged commits), removes each merged worktree (`git worktree remove` at `:1826`), removes the parent workspace directory once empty, and marks the worker session removed **only** after every member has `worktree_removed` complete. Partial cleanup stays retryable.
- **Verifier cleanup (`machine/service.js:1207-1209,1478-1480`):**
  - On both normal stop and fatal stop of a multi-repo verifier, iterate `session.repos` and run `git -C <member.path> worktree remove --force <member.worktree>` per member, then remove the empty parent workspace directory.
- **Plan discovery, document reads, artifact CLI/browser routing, startup registration, and archived reads (`viewer/app/views.js`, `viewer/app/documents.js`, `viewer/app/remote-plan.js`, `viewer/app/cards.js`, `viewer/app/card.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`, `viewer/app/hub.js`, `viewer/pages/thread.js`, `viewer/pages/diagram.js`, `viewer/pages/picture.js`):**
  - Shared helper `primaryRepo(thread)` returns `{ path, worktree, default_branch }` (single-repo: `thread.project`, `thread.worktree`, `thread.default_branch`; multi-repo: the `thread.multi_repo.repos` entry matching `thread.multi_repo.primary`).
  - Live plan discovery and status lookup (`views.js:43-48,119-136` `readStatus`), lead-start plan registration (`sessions.js:476`), hub-startup plan registration (`hub.js:91-94`), `MAP.md`/`IDEA.md`/`PLAN.md` reads (`documents.js`, `remote-plan.js`), `artifact`/`diagram`/`image.mockup` path resolution (`cards.js`), local `card.js` artifact validation (`viewer/app/card.js:322-335`, using `process.env.WHEELCHAIR_PRIMARY_WORKTREE || process.cwd()`), live viewer graph/mockup/picture URL construction (`viewer/pages/thread.js:1493,1516`, `viewer/pages/diagram.js:16-29`, `viewer/pages/picture.js:124-149`, using `thread.primary_worktree || thread.worktree`), and **archived** document/diagram/mockup reads (`threads.js:297,316,331`, reading from `primaryRepo(thread).path` on `thread.machine` on `thread.branch` / `origin/<thread.branch>` after archive, never passing `"multi:<id>"` to local Git) all route through `primaryRepo(thread)`.
- **Archive (`machine/service.js:1538-1575`):**
  - Archiving a multi-repo thread sweeps every member worktree in every session's `session.repos` (including any leftover verifier workspace): commits dirty tracked/untracked work as `WIP: archived` per repo where possible (skipping WIP commit for detached verifier worktrees), removes clean worktrees (keeping any mid-rebase or failed-WIP worktree), and removes empty parent workspace directories.
  - Session ownership retention checks whether **any** member worktree path in `session.repos` was kept on disk; if so, keeps the session record with the remaining member entries so a later archive retries them.

### 3. Multi-PR `done` card, PR gate, ordered auto-merge, `check` card, `merged` card, and stubs (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/pr-gate.js`, `viewer/app/auto-merge.js`, `viewer/app/threads.js`)

- **`done` card contract:**
  - Single-repo thread: unchanged (`pr_url` and `head` required; `prs` forbidden).
  - Multi-repo thread: `prs` required (non-empty array of `{ repo, pr_url, head }`, ordered by desired merge order; top-level `pr_url` and `head` forbidden). Validation:
    - Each `repo` must match an alias in `thread.multi_repo.repos`; no duplicate `repo` aliases or duplicate `pr_url`s.
    - Each `pr_url` must match `^https://github.com/([^/]+/[^/]+)/pull/\d+$`.
    - Each `head` must be a 40-character lowercase hex commit SHA.
  - **Order- and URL-bound composite `done` head:** Hub computes `head = sha256(prs.map(p => `${p.repo}\t${p.pr_url}\t${p.head}`).join('\n')).slice(0, 40)` (preserving declared merge order and PR URLs so reposting in a new order or with a replacement PR produces a new `head`), stores it as `card.head`, and returns `{"id":"<id>","kind":"done","head":"<40-hex>"}` from `card.js` for the lead to pass to the `check` card.
- **Result delivery (`viewer/app/cards.js:309-315`):**
  - When a `result` card carries `commits: { [alias]: sha }`, `cards.js` includes `(commits: alias1=sha1, alias2=sha2, ...)` in the formatted `[wc:from <session>] result ...` message delivered to the starter so sub-leads and leads receive the exact commit map.
- **PR readiness gate (`viewer/app/pr-gate.js`, `viewer/app/cards.js`, `viewer/app/hub.js`):**
  - Run all per-PR `checkPr` calls and the machine `POST /v1/threads/changed-repos` check **in parallel** under a single shared 20-second deadline (staying inside the machine's 30-second synchronous relay budget). Put both the deadline check and the idempotent replay check **inside** the per-thread serialized queue (`hub.js:158-168,234-247`) immediately before saving: if the deadline expired, abort before saving and return `422` (`"timed out checking pull requests on GitHub; try again"`, so the synchronous relay preserves the exact message to `card.js` instead of turning `5xx` into `503`). Treat a retry as idempotent (returning the existing `{ id, kind: "done", head }`) **only** when the normalized `done` payload (all fields: `title`, `can_do`, `left_as_is`, `prs`, `note`, `verified`, `verification`) is identical to the latest current `done` card; otherwise save as a new `done` card as usual.
  - For every entry in `done.prs`:
    1. Verify `<owner>/<repo>` extracted from `entry.pr_url` matches `member.origin_slug` (case-insensitive; refused `422` if mismatched).
    2. Run `checkPr` against `entry.pr_url`, verifying `headRefName === thread.branch`, `baseRefName === member.default_branch`, `headRefOid === entry.head` (always required, for both open and merged PRs, matching `pr-gate.js:10-15`), and state is merged or ready.
  - Refuse `done` (`503` — try again, matching `done` never being queued) if `thread.machine` is unreachable, and refuse `422` if any changed member repo is omitted from `done.prs`.
- **Ordered auto-merge & restart/timeout handling (`viewer/app/auto-merge.js`, `viewer/app/hub.js`):**
  - Reuse the existing attempt record schema (`outcome`: `'started' | 'held' | 'merged' | 'failed' | 'not-ready' | 'unknown'`, `reason`, `card`) extended with `merged: [alias...]` and `prs: done.prs` for multi-PR attempts.
  - Serialize multi-PR auto-merge runs per `thread.id` via an in-memory per-thread queue in `auto-merge.js` so a reordered `done` + `check` never overlaps an in-flight merge call from an earlier run; persist `outcome: 'started'`, `merged: []`, `prs: done.prs` **before** awaiting the per-thread queue so a hub restart while queued still has a durable record for startup reconciliation.
  - Existing gates apply unchanged (auto-merge enabled, every `done` card verified on `full` verification, `check` card accepted).
  - For a multi-PR `done` card:
    1. Persist `outcome: 'started'`, `merged: []`, `prs: done.prs` **before** awaiting the per-thread queue or starting the GitHub preflight (matching single-PR `auto-merge.js:39-60` so a hub restart while queued or during preflight is caught by startup reconciliation).
    2. Re-check GitHub readiness for **all** entries in `done.prs` before merging any:
       - For any entry already `MERGED`, require `headRefOid === entry.head` (if it was manually merged at a different SHA, halt with `outcome: 'not-ready'` and alert the user); otherwise add its alias to `alreadyMerged`.
       - For every unmerged entry, apply the **strict** auto-merge readiness criteria (`auto-merge.js:71-74`, refusing `BLOCKED` / review-required, requiring `headRefOid === entry.head`).
       - If zero unmerged entries remain, persist `outcome: 'merged'` with `merged: alreadyMerged` and finish (no failure notice). If any unmerged entry fails strict readiness, merge nothing, persist `outcome: 'not-ready'` with `merged: alreadyMerged`, and post the "Not merged automatically" `needs` card naming already-merged PRs (if any) and the blocking repo(s)/reason.
    3. Persist `merged: alreadyMerged`, then merge remaining unmerged entries sequentially in `done.prs` order using exact-head `sha` merge. Before **each** PR merge, re-check that `auto_merge === 'on'` (`auto-merge.js:84`) and (new for multi-PR, using the same `latest.head === head` comparison as `auto-merge.js:106`) the latest current `done` card still has `latest.head === head` (so a metadata-only repost with the exact same `prs` / composite `head` does not halt an in-flight merge; if `auto_merge` is off or `latest.head !== head`, halt, persist `outcome: 'held'` with `merged`, and post a "Not merged automatically" card if any PRs already merged). Persist `merged` after **each** individual PR merge. When all entries finish, persist `outcome: 'merged'` with all aliases in `merged`.
    4. If merging entry `k` returns a definite error, stop immediately without merging `k+1..n`, persist `outcome: 'failed'` with `merged` and `reason`, and post a "Not merged automatically" `needs` card listing all confirmed-merged PRs (including pre-merged ones) and the failing repo/reason.
    5. If merging entry `k` times out or loses its network response (`unknown`), immediately stop without merging `k+1..n`, re-query entry `k`'s PR state on GitHub once (adding it to `merged` if confirmed merged), persist `outcome: 'unknown'` with `merged`, and post a "Not merged automatically" `needs` card naming confirmed-merged PRs, the unclear PR, and remaining PRs.
    6. When `auto_merge_delete_branch` is on, delete the remote branch **only** for PRs merged by this auto-merge run (never pre-merged PRs), following `auto-merge.js:67-70,95-99` (delete on the PR's head repository only if the ref still points to the exact merged `head` SHA).
    7. **Hub restart handling (`hub.js` startup):** Never auto-resume an interrupted multi-PR merge after a restart. For any multi-PR attempt still in `outcome: 'started'`, query GitHub for each PR in `attempt.prs` to update `attempt.merged`: if **every** PR is now confirmed `MERGED` at its exact `head`, finalize with `outcome: 'merged'` (and post no failure notice); otherwise mark `outcome: 'failed'` (`reason: "hub restarted during multi-PR merge"`) and post a "Not merged automatically" `needs` card naming all confirmed-merged PRs and which remain so the user can merge the rest safely.
- **`merged` card, extended `donePr`/`donePrs` helpers, & waiting stubs (`viewer/app/threads.js`, `viewer/app/chat.js`, `viewer/app/project-lead-actions.js`, `viewer/app/peers.js`, `viewer/app/handoff.js`):**
  - Extend existing `donePr(thread, opts)` (`viewer/app/handoff.js:113-115`) rather than replacing its signature—preserving `includeReplaced`, the `valid` trim filter, and the `thread.imported` cutoff/fallback for single-repo threads—so that on a multi-repo `done` card it returns the primary repo's PR URL if present in `card.prs` else `card.prs[0].pr_url`. Add companion `donePrs(thread, opts)` returning all PR URLs (`single-repo`: `[donePr(...)]` when non-null; `multi-repo`: `card.prs.map(p => p.pr_url)`). Wire callers without changing single-repo behavior:
    - `viewer/app/threads.js:534-555` (`pollMerged`): single-repo threads keep their existing `donePr`/`thread.imported.pr_url` lookup and URL lock check unchanged; multi-repo threads poll **every** URL in `donePrs(thread)`, re-check under the thread lock that `latest.head === polledHead` before posting `merged`, and post `merged` with `pr_url: donePr(thread)` and `prs: latest.prs`, deduplicating via `merge_noticed_url`.
    - `viewer/app/chat.js:146,158-159`: keeps existing `donePr` calls (preserving `includeReplaced` for `parent_pr_url`) and adds `prs: latest.prs` for multi-repo threads.
    - `viewer/app/project-lead-actions.js:32-59`: keeps single-repo outside threads on existing `donePr(thread)` unchanged; for outside **multi-repo** threads, populates `outsideUrls` with every stored PR URL across all `done` cards (including earlier/replaced `done.prs` entries) so no secondary or superseded PR URL can leak to another project's lead.
    - `viewer/app/peers.js:62`: keeps `currentDone(thread)?.pr_url` for single-repo threads; on multi-repo threads falls back to primary-or-first `currentDone(thread)?.prs` URL (plus `prs`).
  - `createStub` on a multi-repo thread inherits `project: parent.project` and `machine: parent.machine`:
    - If `depends_on_parent: true` **or** `commits` is non-empty (such as a missed-merge or closed-PR follow-up stub), inherits `parent.multi_repo` (preserving the exact source repos/aliases the parent touched even if the group was later edited or deleted).
    - Otherwise (`depends_on_parent: false` with no `commits`), snapshots the current `settings.multi_repo_projects` definition if it still exists (falling back to `parent.multi_repo`).
  - Multi-repo stub `commits` entries are repo-qualified as `<alias>:<40-hex>` (validated against the stub's `multi_repo.repos`; single-repo stubs keep bare `<40-hex>`). When opening a stub with repo-qualified `commits`, `threads.js` renders them grouped/labeled by repo alias so the stub's lead cherry-picks each via `wc.js git cherry-pick --repo <alias> <sha>`.
  - `pollWaiting` for a `depends_on_parent: true` stub whose parent is multi-repo polls each exact `pr_url` in the parent's latest `done.prs` via `gh pr view <pr_url> --json state` (requiring no local repo `cwd` on the hub and never matching stale historical merged PRs on the branch), unblocking only when every PR has `state === "MERGED"` (matching single-repo's plain waiting + "Start now anyway" UI if any PR closes, with no extra `waiting_closed_prs` field). While a multi-repo parent has no `done.prs` yet, `pollWaiting` keeps the dependent stub waiting (never unblocking without a complete `done.prs` set); single-repo `pollWaiting` (`threads.js:576-582`) remains unchanged.
- **Non-goal enforcement & branch-ownership check (`permit`, `viewer/app/cards.js:23,50`, `viewer/app/threads.js:405`):**
  - Posting a `permit` card on a multi-repo thread is refused (`422`: `"permit is only supported on single-repo threads"`).
  - On single-repo threads, `permit` branch-ownership checks (`cards.js:23,50`, `threads.js:405`) also check active multi-repo threads' member repositories (`thread.multi_repo.repos` `path` / `origin_slug` with `thread.branch`), refusing a `permit` whose PR targets a branch owned by an unarchived multi-repo thread.

### 4. Project lead, Project tools/keys, Try, Handoff, Windows bridge, Assistant, and Peers

- **Project lead (`viewer/app/project-lead.js`, `viewer/app/project-lead-actions.js`, `machine/lib/project-lead.js`):**
  - Keyed by `(machine, "multi:" + id)`.
  - Admission & deletion durability: `viewer/app/project-lead.js` refuses opening, creating, or refreshing a project lead for `"multi:<id>"` when `id` is not in `settings.multi_repo_projects`; includes deleted multi-repo groups in `stop_pending` reconnect retry AND preserves `stop_pending` for deleted multi-repo groups when Project Leads are re-enabled (`project-lead.js:130-156`); and `viewer/app/project-lead-actions.js` refuses every action (`422`: `"this multi-repo project was deleted"`) when the group no longer exists.
  - Machine creates a read-only workspace `<stateDir>/worktrees/multi-<id>/project-lead-<threadId>/` containing a sparse clone (excluding harness config paths) for each member repo at `<workspace>/<alias>/`.
  - `refresh` reconciles the workspace against the current `multi_repo_projects` member list: verifies each `<alias>` clone's `origin` URL matches the current member `path` (removing and re-cloning if it points to a different repo), adds clones for new aliases, removes folders for removed aliases, refreshes all clones, and returns `{ ok: true, commits: { [alias]: sha } }`.
  - `project-lead-actions.js` matches threads with `(machine, "multi:" + id)` and `start` creates a new multi-repo thread in that group.
- **Project tools & keys (`viewer/app/routes.js`, `machine/lib/project-tools.js`, `machine/service.js`, `connectors/claude/machine.js`, `viewer/pages/project-tools.js`):**
  - Tools and keys remain stored per git repo (`.mcp.json`, `.wheelchair/tools/`, git-common-dir key store).
  - On a multi-repo project's Settings tab, display and edit the **primary repo's** tools and keys (calling the existing per-repo routes with the primary repo's `path`), with a plain note that secondary repos' tools are not loaded in multi-repo threads.
  - When launching a tool-bearing session (including live account switches) in a multi-repo thread, machine loads project tools, keys, and `sharedTools.findSharedProject` (`machine/service.js:1003`) from `session.primary_worktree` only; updates `threadWorktree` detection (`machine/service.js:771,800,989`, `viewer/app/sessions.js:175`) to recognize multi-repo shared workspace roots (`<stateDir>/workspaces/<thread-id>/`) and their `primary_worktree` for shared-checkout `folder` diagnostics, and appends skipped-secondary-repo notices to the existing `folder` problems list (`machine/service.js:1021`, stored in `stored.state.folder` at `viewer/app/sessions.js:174` and rendered by `projectToolProblems` at `sessions.js:155`, preserved across start, retry, and account switch); preserves `session.primary_worktree` as `cwd` for ordinary stdio MCP servers (resolving path-containing relative `command`s—those containing `/`, such as `./bin/server`—against `session.primary_worktree` while bare executable names like `node` or `npx` still resolve via `PATH`, setting `cwd: session.primary_worktree` for Codex `connectors/codex/machine.js:77-92`, and wrapping stdio launch cwd in the generated MCP config for both Claude `connectors/claude/machine.js:74-86` and Antigravity `connectors/agy/machine.js:100`); passes **one generated MCP config** (containing the validated, filtered primary-repo servers and folder tools after applying Windows skips and wrappers, never the raw `.mcp.json`) via Claude's `--mcp-config` (`machine/service.js:1064-1099`); and routes `wc.js tool` discovery, keyed execution, and key status (`machine/service.js:2576-2615`) against `session.primary_worktree || session.worktree`.
- **Try, Handoff, and Windows bridge (single-repo only):**
  - **Try (`machine/lib/try.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`):** Single-repo Try unchanged. On a multi-repo thread, Try routes return `422` (`"Try is not supported for multi-repo threads yet"`), and the Thread page hides/disables Try with that reason.
  - **Handoff (`viewer/app/handoff.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`):** Single-repo handoff unchanged. Exporting a multi-repo thread returns `422` (`"Handoff is not supported for multi-repo threads yet"`), and the Thread page hides/disables Export with that reason.
  - **Windows bridge (`machine/lib/win.js`, `machine/service.js`):** `wc.js win` on a multi-repo thread returns `422` (`"Windows bridge is not supported on multi-repo threads yet"`), and any `Runs on Windows` tool in the primary repo is skipped on multi-repo sessions with an explanatory entry in `project_tools.problems`.
- **Personal assistant & peers (`viewer/app/assistant-actions.js`, `viewer/app/peers.js`):**
  - `assistant projects` returns multi-repo projects alongside single-repo projects (`{ id, name, project: "multi:<id>", multi_repo: true, primary, repos }`), and `assistant start --project multi:<id> --machine <name>` creates a multi-repo thread.
  - `peers.js` matches `sameProject` by equal `(machine, project)` (including `"multi:<id>"`).

### 5. UI (`viewer/pages/projects.html`, `projects.js`, `threads.html`, `threads.js`, `new.js`, `thread.html`, `thread.js`, `project-tools.js`)

- Implement the visual layouts and states shown in the three agreed mockups (`mockup-projects-multi-repo.html`, `mockup-create-multi-repo-modal.html`, `mockup-done-card-multi-pr.html`):
  - **Projects page:** Lists multi-repo projects alongside single-repo projects with a repo-count pill; selecting one shows its member repos (with Primary badge), Work tab threads, and Edit/Manage repos/Delete group controls; includes "New multi-repo project" button opening the creation sheet (name, machine, manual repo picker, "Scan folder" shortcut, primary selector).
  - **New thread modal (`new.js`):** Offers multi-repo projects alongside single-repo projects (with repo-count badge) and includes a "New multi-repo project" action that opens the same creation sheet.
  - **Threads list:** Groups multi-repo threads under the project's name and pins its Project Lead row.
  - **Thread page:** Shows the multi-repo project name and member repo chips in the header; renders multi-PR `done` cards with ordered PR rows (repo label, PR link, order/status badge), "What you can do now", and "Left as is".

### 6. Protocol & router updates (`protocol/app/`, `viewer/AGENTS.md`, `machine/AGENTS.md`)

- **Shared rules placement (`CONTRIBUTING.md` single-source rule):**
  - `protocol/app/cards.md`: document `result.commits` (`{ [alias]: sha }`) AND update "The commands, in one place" (`cards.md:247-262`) as the single shared home for multi-repo `wc.js git --repo <alias>` and workspace-wide `wc.js git worktree-remove <worker-session>` (no `--repo`); do not duplicate these command rules across individual role files.
  - `protocol/app/cards-lead.md`: document `done.prs`, order/URL-bound composite `done` receipt `head`, `merged.prs` and all-PR completion rule (`cards-lead.md:175`), multi-repo `<alias>:<sha>` `stub.commits`, and `permit` refusal / multi-repo branch-ownership check (no duplication in `cards.md`).
- **Role files (`lead.md`, `sub-lead.md`, `worker.md`, `reviewer.md`, `verifier.md`, `mapper.md`, `designer.md`, `project-lead.md`, `repo-law.md`):**
  - **Workspace & repo law (`repo-law.md`, `reviewer.md`, `verifier.md`):** Multi-repo sessions run at `<workspace>/` with member checkouts at `<workspace>/<alias>/`. Plan documents live under `<primary>/docs/plans/<slug>/` (reviewers and verifiers read `<primary>/docs/plans/<slug>/IDEA.md` and `PLAN.md`). Edits and review/verification judgements for `<workspace>/<alias>/` follow that repo's own law file (`CONTRIBUTING.md`, etc.) at that repo's merge-base; plan files in `<workspace>/<primary>/docs/plans/` follow the primary repo's law.
  - **Primary-repo artifacts (`mapper.md`, `designer.md`):** Mapper fetches every member repo and commits `docs/maps/` and `docs/plans/<slug>/MAP.md` in `<primary>`; designer writes mockups under `<primary>/docs/plans/<slug>/artifacts/` and commits them in `<primary>`.
  - **Sub-lead (`sub-lead.md`):** Targets the current owner (replacement worker session name when replaced) with workspace-wide `worktree-remove`; runs `wc.js diff size` (aggregating across all member repos, excluding `docs/plans/` only in primary, and emitting a runnable multi-repo scout command with absolute worktree paths) for the mandatory diff-size review; merges every ahead worker branch before `worktree-remove`; passes `result.commits` in `task: "build"`; and for lighter-mode "Defer them and finish" restart recovery (`sub-lead.md:43,342`), persists the per-repo target commit map (`<alias>=<sha>, ...`) in the Log and requires every secondary member repo's `HEAD` to equal its target and the primary repo's `HEAD` to equal its target or be a `docs/plans/`-only descendant (`sub-lead.md:46-47`) before resuming that decision.
  - **Worker (`worker.md`):** Multi-repo workers populate `result.commits: { [alias]: sha }`.
  - **Multi-repo verification (`verifier.md`, `lead.md`, `sub-lead.md`):** Verifier checks out all member repos at `thread.branch` and ends its report with `COMMITS: <alias>=<sha>, ...` covering all member repos; each changed repo uses its own comparison/picker base and (on `full` verification, if its own `AGENTS.md` has `Test picker and full run`) its own pre-push full run `<log-dir>/<alias>/summary.txt`; `verified: true` (on `full`) or `verification: 'quick'` (on `quick`) holds only when every entry in `done.prs` matches its verified commit from the verifier `COMMITS:` or sub-lead build `result.commits` (allowing only `docs/plans/` diff in the primary repo), every omitted member repo has zero commits ahead of its default branch, and no surviving gap was pushed as-is.
  - **Pushing, opening PRs, and Making the pull request mergeable (`lead.md:550-558,731-800`, `viewer/app/pr-wait.py`):**
    - In step 1 (small fix) and step 8.1 (planned build), push and open a PR (`wc.js git push --repo <alias> -u origin HEAD:wc/<thread-id>`, `wc.js git pr --repo <alias>`) in **every** member repo that has commits ahead of its `default_branch` (never pushing untouched repos).
    - **Steps 0–8 across N PRs:** Extend `viewer/app/pr-wait.py` to accept multiple `<pr-url>@<pushed-commit>` pairs alongside `<window-start>` (keeping the single-PR CLI form backward-compatible), polling all open PRs in each 60-second tick against one shared 30-minute window (capped at 10 minutes per invocation, reset whenever any repo push adds commits) and stopping immediately as soon as **any** PR is `DIRTY`, `BEHIND`, failed check, `CLOSED`, `OPEN` with `head changed` (`headRefOid !== pushed-commit`, matching `pr-wait.py:28`), or `MERGED` at another commit—identifying the affected `<pr-url>` in the `STOP:` line—or once **all** PRs are ready or merged at their pushed commits.
    - **Repair (step 7):** Run fetch/merge/fix/commit/push against the specific `<alias>` repo (`--repo <alias>`), re-verify across the workspace, and run that repo's full run if required before pushing.
    - **Closed (step 5):** If any PR in the set is `CLOSED`, say which PR closed and stop without posting `done`.
    - **Merged at another commit (step 4):** Fetch `origin pull/<n>/head` in that repo and check `git -C <alias> merge-base --is-ancestor <pushed> <merged>`: if exit 0 (the pushed commits landed), adopt `<merged>` as that repo's head, fast-forward `<workspace>/<alias>` to `<merged>` (`wc.js git merge --repo <alias> --ff-only <merged>`) before any further workspace verification, and continue waiting for the remaining PRs (posting `done` with `<merged>` for that repo once all PRs are ready/merged); if exit 1 (missed the merge), post a `stub` with `depends_on_parent: false` listing the missed `<alias>:<sha>` commits, and if any sibling PRs are still `OPEN`, post a `needs` card listing those still-open sibling PRs and the stub so the user can merge or close them without treating the missed commits as landed, ending the wait.
    - **Ready (step 3):** Once every PR in the set is ready or merged (at its pushed commit, or at an adopted merged commit containing it), post `done` with `prs: [{ repo, pr_url, head }]` ordered by desired merge order.
  - **PR readiness restart recovery (`lead.md:816-834`):** On restart while finishing a multi-repo thread, first run `git -C <alias> status --untracked-files=no` (aborting unfinished merges) across every member repo: if **any** member repo has tracked-file edits, stop immediately and ask the user in a `question` card before checking accepted `done` or `CLOSED` PRs (preserving `lead.md:818-824` precedence). Next, fetch every member repo. If an accepted `done` card exists and for every entry in `done.prs` local `<alias>` `HEAD` is an ancestor of `entry.head` (and omitted repos have zero commits ahead of their default branch), nothing to do. Otherwise, reconstruct the complete PR set by checking `gh pr list --head wc/<thread-id> --state all` across **every** member repo (so a repo whose PR already merged before the first `done` is not dropped after fetching its default branch): first check if any changed member repo (commits ahead of its default branch) has **no** PR at all—if so, stop and ask the user in a `question` card before taking any `CLOSED` exit; next, if every changed/PR-bearing repo's PR is `CLOSED`, nothing to do (`lead.md:827`); if **some** PRs are `CLOSED` while others are `OPEN`/`MERGED`, do not resume polling or post a partial `done`—stop and ask the user in a `question` card; if no PR is `CLOSED` and every changed/PR-bearing repo has an `OPEN` or `MERGED` PR whose head equals its local tip, resume readiness waiting (`OPEN`) or post `done` (`MERGED`); if anything else differs (local/PR divergence), change nothing and ask the user in one `question` card listing each repo's state.
  - **Step 9 ("After done") with mixed PR states:** Check `gh pr view <pr_url> --json state` for every entry in `done.prs`:
    - If **every** PR in `done.prs` is `MERGED`: the thread is finished—any reported problem becomes a `stub` (`depends_on_parent: true`), matching single-repo `lead.md:579` (never reopening a fully merged thread with a new PR).
    - If **any** PR in `done.prs` is `CLOSED`: do not edit in place or post a replacement `done`; report which PR(s) are closed, and if the user asks for a follow-up, post an independent `stub` (`depends_on_parent: false`) naming the closed/merged/open PRs so it never blocks on a closed PR.
    - If at least one PR is `OPEN` and no PR is `CLOSED`, and the fix requires edits in any repo whose PR is `MERGED`: post a `stub` (`depends_on_parent: true`) instead of editing in place.
    - If at least one PR is `OPEN` and no PR is `CLOSED`, and the fix only touches repos whose PRs are still `OPEN` (or untouched member repos that will open a new PR): fix in place, push, verify, and post a new `done` card whose `prs` retains all already-`MERGED` entries from the previous `done.prs` alongside the updated/new open PRs (so `done.prs` remains the complete PR set for `merged` and dependent stubs).
  - **Step 10 ("Check it yourself") on multi-repo:** Before starting the steps-only verifier (and on restart), check every `done.prs` repo has `HEAD === entry.head` (fast-forwarding if ancestor) **and** every omitted member repo has zero commits ahead of its `default_branch`; start the steps-only verifier on `thread.branch`, verify its `COMMITS:` line matches every `entry.head` in `done.prs` and each omitted repo's clean tip, and post the `check` card with the `done` card's composite `head`.
  - **Multi-repo `project-lead`:** Workspace of sparse clones and `refresh` across all members.
- Update `viewer/AGENTS.md` and `machine/AGENTS.md` for any new helper files or changed ownership per `CONTRIBUTING.md`.

### 7. Non-goals

- Combining repositories into a monorepo or altering on-disk repository structure.
- Spanning a single thread across multiple machines.
- Multi-repo `permit` (fixing someone else's pull request).
- Multi-repo Try, multi-repo thread handoff (export/import), multi-repo Windows bridge, and cross-repo project tool merging.

### 8. Targeted validation commands

- `node --test viewer/test/multi-repo-projects.test.js`
- `node --test viewer/test/pr-wait.test.js viewer/test/app-permit.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-merged.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js`
- `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/project-mcp-agy.test.js machine/test/project-tools-state.test.js`
- `node --test viewer/test/protocol-rules.test.js`
- `npm --prefix viewer run test:browser -- app-multi-repo.spec.js browser.spec.js app-settings.spec.js`
- Manual protocol review per `CONTRIBUTING.md` ensuring each updated role document still produces the exact inputs the next role expects.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Hub crash in the millisecond window between saving an accepted `check` card and persisting `outcome: 'started'` in `afterCheck` | Rare path (`realism.md`): requires a crash inside a sub-second window; matches existing single-repo `auto-merge.js` behavior and the user can still merge on GitHub | review-round-2 |
| Hub crash mid-ordered-merge coinciding with a GitHub API outage during startup reconciliation | Rare path (`realism.md`): requires two unlikely failures together (hub restart in the seconds between sequential merges + simultaneous GitHub outage); user can check/merge remaining PRs on GitHub | review-round-3 |
| Same-head `done` repost withdrawing `verified: true` during the seconds an ordered auto-merge is in flight | Rare path (`realism.md`): requires a lead to repost the exact same `prs` composite head with `verified` removed inside the narrow merge window after `check` was accepted | review-round-9 |
| User clicking Restart lead during the few seconds an earlier first-start with a lost HTTP reply is still fetching/preparing tools before tmux launches | Rare path (`realism.md`): requires two unlikely events inside a narrow window (lost HTTP reply + immediate manual Restart before tmux launch completes) | review-round-9 |
| Parent thread posting a brand-new `done` card during the exact sub-second `gh pr view` call of `pollWaiting` | Rare path (`realism.md`): sub-second race between two actors; matches existing single-repo `pollWaiting` locking | review-round-9 |
| After-done fix opening a new secondary PR that is merged externally before `done` is posted, coinciding with a lead restart and default-branch fetch | Rare path (`realism.md`): requires three unlikely events together (in-place after-done fix adding a brand-new secondary repo PR + external merge before `done` + lead restart) | review-round-10 |
| Last old PR in `done.prs` merging externally during an in-progress after-done fix that is opening a new secondary PR before replacement `done` lands | Rare path (`realism.md`): requires an after-done fix adding a brand-new secondary PR simultaneously with external merge of the last old PR; matches single-repo `pollMerged` (`threads.js:538`) | review-round-11 |
| Machine crash mid-`git worktree add` leaving a half-written member directory without valid `.git` registration or `node_modules` links | Rare path (`realism.md`): crash that leaves partially written/corrupted checkout state on disk | review-round-11 |
| Machine crash between two completed worktree-creation steps followed by archiving without restarting | Rare path (`realism.md`): requires a machine-service crash inside the sub-second window between worktree creations and archiving instead of restarting | review-round-15 |
| Hub crash in the milliseconds between saving multi-repo group deletion to `settings.json` and the machine stop call returning | Rare path (`realism.md`): sub-second crash window; `project-lead-actions.js` already refuses every action on a deleted group | review-round-15 |
| Remote-machine live artifact read route (`viewer/pages/diagram.js:20-25`) | Pre-existing single-repo behavior explicitly declined in Review Round 5 as out of scope for multi-repo | verification-1 |
| Projects Work board first column label `"Idea"` vs mockup `"Mapping"` | Preserves existing single-repo Projects board stage names and existing tests (Decision #3) | verification-1 |
| 390×844 phone viewport scroll on Done card below existing thread header and composer | Existing app thread header controls and member chips sit above the scrollable chat container; the Done card scrolls cleanly without clipping | verification-1 |
| Projects Work board card layout (`planning`/`implementing` above slug) | Existing single-repo Projects Work board card markup shared across all projects (Decision #3) | verification-2 |
| Create multi-repo sheet manual "Pick a repo or enter its full path / Add repo" row below member list | Explicitly required by Spec §5 (manual repo picker alongside "Scan folder") | verification-2 |
| Single-repo `wc.js git pr --repo` returns 400 | Spec §2 explicitly reserves `--repo` on `wc.js git` as the multi-repo alias selector and requires 400 on single-repo threads | verification-3 |
| Projects `+ Multi-repo project` button height (`30px`) vs mockup (`38px`) | Matches adjacent `New project / Clone` button height in the existing Projects header bar | verification-3 |
| Pre-existing Firefox flake in `app-settings.spec.js:2060-2064` (`a late model re-read never undoes a newer save`) | Reproduced on comparison commit `6350ecf1` and passed in `verifier-5` (`364/364`); model save/re-read untouched by this change | verification-3 |
| Literal `--repo=` PR body prefix or file literally named `--repo` passed to `wc.js git` | Rare path (`realism.md`): input that does not occur in ordinary running | verification-4 |
| Live account switch on a running multi-repo Project Lead immediately after editing the group's primary repo without restarting | Rare path (`realism.md`): requires two unlikely events together (changing a group's primary repo + live usage-limit account switch before restart) | verification-4 |
| Built "Left as is" panel ~17 px taller than Done-card mockup at 390×844 (`viewer/pages/thread.css:184,194`) | Existing single-repo Done card CSS shared across all threads (Decision #3) | verification-4 |
| Lead small-fix / after-done-fix wording for two changed repos both opting into `Test picker and full run` (`lead.md:120,143`, `verifier.md:46`) | Rare path / minor wording (`realism.md`): small fix spanning two opted-in repos simultaneously, reconciled by existing multi-repo verification rules | verification-4 |
| GitHub merge response failing with bare `EOF` string without timeout/connection/JSON error (`viewer/app/auto-merge.js:161-175`) | Rare path (`realism.md`): requires bare `EOF` transport failure coinciding with an actual server-side merge; user still gets the "Not merged automatically" card | verification-5 |
| `cards-lead.md:245` general stub wording vs `lead.md:572` closed-PR independent stub rule | Minor wording (`realism.md`): `lead.md:572` explicitly specifies `depends_on_parent: false` when any PR in `done.prs` is closed | verification-5 |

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

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §1–§8 updated with all 24 Round 1 fixes (see Round 1 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Hub-restart recovery auto-resuming merges is more complex than halting and alerting | upheld | Cut auto-resume on hub restart; halt, reconcile already-merged PRs, mark `failed`, and post "Not merged automatically" in Spec §3 |
| intent | minor | Auto-merge attempt record should extend existing `outcome` schema instead of parallel `status` | upheld | Extended existing `outcome` record with `merged` and `prs` in Spec §3 |
| intent | minor | Clarify creating a multi-repo project from New thread modal (`IDEA.md`, `new.js:242`) | upheld | Added "New multi-repo project" button in New thread modal opening the same creation sheet in Spec §5 |
| intent | minor | Repo law: use `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js` wrapper | upheld | Updated Spec §8 to use `bash machine/test/run.sh ...` |
| intent | minor | Refuse multi-repo `done` when machine is unreachable instead of skipping changed-repo check | upheld | Required machine changed-repo check (503 try-again when unreachable) in Spec §3 |
| mechanics | blocking | Multi-repo "Check it yourself" (step 10) cannot check out composite `done` head | upheld | Specified per-repo `done.prs` head check, steps-only verifier `COMMITS:` comparison, and composite `head` on `check` card in Spec §6 |
| mechanics | blocking | Admission allows member repos without a GitHub `origin`, failing fetch/PR later | upheld | Required GitHub `remote.origin.url` (`owner/repo` slug) for every member repo at admission in Spec §1 |
| mechanics | blocking | Ambiguous "or merged" phrase in exact-head PR gate check (`pr-gate.js:10-15`) | upheld | Removed "or merged"; always require `headRefOid === entry.head` in Spec §3 |
| mechanics | blocking | Sub-lead build `result` needs `commits` map so lead can check every PR head | upheld | Added `result.commits` map to sub-lead `task: "build"` result in Spec §6 |
| mechanics | major | Auto-merge recovery/loop must honor `auto_merge` switch and current `done` | upheld | Cut hub-restart auto-resume and added per-PR `auto_merge` + current-`done` re-check in live loop in Spec §3 |
| mechanics | major | Hub crash in millisecond window between saving `check` card and persisting `outcome: 'started'` | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-2`) |
| mechanics | major | Network drop / timeout during GitHub merge (`outcome: 'unknown'`) leaves remaining PRs unclear | upheld | Re-query PR state once on timeout/network drop, halt without merging rest, persist `outcome: 'unknown'`, and alert user in Spec §3 |
| mechanics | major | Extend startup rollback through tool prep, tmux launch, and cancellation (`machine/service.js:862-909`) | upheld | Wrapped entire multi-repo startup through tmux launch in rollback handler in Spec §2 |
| mechanics | major | Replacement worker needs `created_worktree: true` ownership and independent `worktree_removed`/`branch_deleted` tracking | upheld | Inherited `created_worktree: true` on replacement workers and tracked `worktree_removed`/`branch_deleted` independently in Spec §2 |
| mechanics | major | Verifier stop (normal & fatal) and archive sweep need per-member worktree cleanup | upheld | Added per-member `git -C <member.path> worktree remove --force` on verifier stop and archive in Spec §2 |
| mechanics | major | Dependent stub repo-qualified `commits` formatting for lead cherry-picking | upheld | Rendered `<alias>:<sha>` grouped by repo in stub context for `wc.js git cherry-pick --repo <alias>` in Spec §3 & §6 |
| mechanics | major | Per-repo tool dispatch for `wc.js tool` and per-server MCP env/key isolation | upheld | Added `wc.js tool --repo <alias>` and per-server env/key binding (no flat session-wide merge) in Spec §4 |
| mechanics | major | Windows bridge (`wc.js win`, `Runs on Windows`) on multi-repo threads | upheld | Scoped out Windows bridge on multi-repo threads (Decision #14; 422 / `project_tools.problems`) in Spec §4 & §7 |
| mechanics | major | Project-lead deletion durability across offline machine (`stop_pending` retry + action refusal) | upheld | Added deleted multi-repo group to `stop_pending` retry and refused actions in `project-lead-actions.js` in Spec §4 |
| mechanics | major | Hub startup plan registration (`hub.js:91-94`) must use `primaryRepo(thread)` | upheld | Added `hub.js:91-94` to `primaryRepo(thread)` routing in Spec §2 |
| mechanics | minor | Add `machine/test/name-guard.test.js` to Spec §8 targeted validation (`test-map.json:134-153`) | upheld | Added `bash machine/test/run.sh machine/test/name-guard.test.js` to Spec §8 |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec §1–§8 updated with all 20 Round 2 fixes (see Round 2 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Clarify `repo-law.md` for multi-repo workspaces (which law governs each member repo and primary repo plan files) | upheld | Specified per-member merge-base law and primary repo plan-file law in Spec §6 |
| intent | minor | Specify exact `cards.md` vs `cards-lead.md` placement for new fields per `CONTRIBUTING.md` | upheld | Listed exact placement in Spec §6 (`cards.md`: `result.commits`, stub `<alias>:<sha>`; `cards-lead.md`: `done.prs`, composite `head`, `permit` refusal) |
| intent | minor | Simpler shape: load project tools from primary repo only instead of cross-repo tool merging + `wc.js tool --repo` | upheld | Cut cross-repo tool merging (Decision #15 superseding #9's merge); load tools/keys/`sharedTools` from `primary_worktree` and note skipped secondary repos in `project_tools.problems` in Spec §4 & §7 |
| mechanics | blocking | Define step 9 ("After done") for mixed merged/closed/open PR sets (`lead.md:578-607`) | upheld | Added mixed-PR step 9 rules (stub if fix touches merged/closed repo; in-place fix retains already-merged PRs in new `done.prs`) in Spec §6 |
| mechanics | blocking | Bind "Check it yourself" (step 10) to omitted member repos too, not just `done.prs` | upheld | Required omitted member repos to have zero commits ahead of default branch before and in `COMMITS:` during step 10 in Spec §6 |
| mechanics | blocking | Carry primary-repo routing through `card.js:322-335`, `viewer/pages/thread.js:1493`, and `viewer/pages/diagram.js:16-29` | upheld | Added `WHEELCHAIR_PRIMARY_WORKTREE` / `thread.primary_worktree` routing for `card.js`, `thread.js`, and `diagram.js` in Spec §2 |
| mechanics | major | Transfer `created_worktree` ownership off dead original worker onto replacement worker (`machine/service.js:1815-1827`) | upheld | Cleared `created_worktree: false` on dead original worker when replacement takes over in Spec §2 |
| mechanics | major | Hub restart reconciliation during simultaneous GitHub API outage | accepted-risk | Rare path (`realism.md`): two unlikely failures together; recorded in Accepted Risks (`review-round-3`) |
| mechanics | major | Preserve deleted multi-repo group's `stop_pending` when Project Leads are re-enabled (`project-lead.js:130-156`) | upheld | Preserved `stop_pending` for deleted multi-repo groups in Project Leads re-enable path in Spec §4 |
| mechanics | major | Live account switch sends `thread.project` (`multi:<id>`) as `project_dir`, rejected as non-absolute (`machine/service.js:916-921`) | upheld | Sent `project_dir: primaryRepo(thread).path` + `multi_repo` on both start and live account switch in Spec §2 |
| mechanics | major | Deliver `result.commits` in the message formatted for the starter (`viewer/app/cards.js:309-315`) | upheld | Added `(commits: alias1=sha1, ...)` formatting in `cards.js:309-315` in Spec §3 |
| mechanics | minor | Aggregate `wc.js diff size` across member repos for sub-lead mandatory diff-size review (`sub-lead.md:172-182`) | upheld | Specified multi-repo `wc.js diff size` aggregation across `session.repos` in Spec §2 & §6 |
| mechanics | minor | Allow `file` and `image` card paths inside recorded member worktrees under `<stateDir>/workspaces/` (`machine/service.js:431-447`) | upheld | Extended `file`/`image` card path boundary to `Object.values(session.repos).map(r => r.worktree)` in Spec §2 |
| mechanics | minor | Add `browser.spec.js` to Spec §8 targeted browser validation (`test-support/test-map.json:30-35`) | upheld | Updated Spec §8 to `npm --prefix viewer run test:browser -- app-multi-repo.spec.js browser.spec.js` |

### Round 4 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Spec §2–§8 updated with all 13 Round 3 fixes (see Round 3 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `stub.commits` belongs in `protocol/app/cards-lead.md`, not `cards.md` (`CONTRIBUTING.md` single-source rule) | upheld | Moved `stub.commits` placement to `cards-lead.md` in Spec §6 |
| intent | minor | Projects Settings tab shouldn't offer a member-repo selector to edit secondary repos' tools that never load under Decision #15 | upheld | Simplified Settings tab to show/edit primary repo's tools & keys with a plain note about secondary repos in Spec §4 |
| mechanics | blocking | Mixed PR set with a `CLOSED` PR strands after-done fixes and `depends_on_parent` stubs | upheld | Updated step 9 rule in Spec §6: any `CLOSED` PR stops in-place edits and uses `depends_on_parent: false` for follow-up stubs |
| mechanics | blocking | Lead PR readiness restart recovery still compares local tip to composite `done.head` (`lead.md:816-834`) | upheld | Added per-repo PR readiness restart recovery rule in Spec §6 |
| mechanics | major | `worktree-remove` must target replacement worker (current owner) and be exempt from `--repo` (`sub-lead.md:163-167,198-201`) | upheld | Clarified workspace-wide `worktree-remove` (no `--repo`) targeting current owner in Spec §2 & §6 |
| mechanics | major | Primary-only tool loading must also route `wc.js tool`, keyed execution, key status, and Claude `.mcp.json` to `primary_worktree` | upheld | Routed `wc.js tool`/keys and Claude `--mcp-config` through `session.primary_worktree` in Spec §4 |
| mechanics | major | Ordered auto-merge must seed `merged` with pre-merged PRs and finalize as `merged` when 0 unmerged PRs remain (including on hub restart) | upheld | Seeded `merged` with already-merged PRs and finalized `outcome: 'merged'` when none remain in Spec §3 |
| mechanics | major | Multi-repo `done` admission needs parallel bounded timeout (<30 s relay) and idempotent retry | upheld | Added parallel 20 s deadline and idempotent composite-`head` retry in Spec §3 |
| mechanics | major | Multi-repo `wc.js diff size` needs binding band, primary-only `docs/plans/` exclusion, qualified excluded paths, and runnable scout command | upheld | Specified aggregate band, primary-only `docs/plans/` exclusion, `<alias>/<path>` exclusions, and runnable scout loop in Spec §2 & §6 |
| mechanics | minor | Primary-worktree browser routing omitted `viewer/pages/picture.js:124-149` and `viewer/pages/thread.js:1516` | upheld | Added `picture.js:124-149` and `thread.js:1516` to `thread.primary_worktree` routing in Spec §2 |
| mechanics | minor | `stub.commits` placement belongs in `cards-lead.md` | upheld | Moved to `cards-lead.md` in Spec §6 |

### Round 5 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Spec §2–§6 updated with all 11 Round 4 fixes (see Round 4 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Put `wc.js git --repo <alias>` and workspace-wide `worktree-remove` in `cards.md` "The commands, in one place" instead of duplicating across role files (`CONTRIBUTING.md:47`) | upheld | Made `cards.md:247-262` the single shared home for `--repo` and `worktree-remove` in Spec §6 |
| intent | minor | Decision #15 still mentions per-member Settings tab editing, conflicting with Spec §4 | upheld | Added Decision #16 superseding #9/#15's Settings tab note |
| intent | minor | PR readiness restart recovery should skip closed PRs ("Nothing to do" when all closed) like single-repo `lead.md:827` | upheld | Aligned closed-PR restart recovery with `lead.md:827` in Spec §6 |
| mechanics | blocking | Ordered auto-merge preflight must use strict `auto-merge.js:71-74` criteria (not `pr-gate.js` allowing `BLOCKED`) | upheld | Required strict `auto-merge.js:71-74` readiness on all unmerged PRs before merging PR #1 in Spec §3 |
| mechanics | blocking | Auto-merge preflight must require exact `headRefOid === entry.head` for already-merged PRs too | upheld | Added exact-head check for already-merged PRs in preflight and hub-startup reconciliation in Spec §3 |
| mechanics | blocking | Put `done` admission deadline and replay check inside the per-thread serialized queue before saving (`hub.js:158-168,234-247`) | upheld | Moved deadline and replay checks inside the per-thread queue before saving in Spec §3 |
| mechanics | blocking | PR readiness recovery before first `done` can drop a PR that merged before `done` after default-branch fetch | upheld | Reconstruct complete PR set via `gh pr list --head wc/<thread-id> --state all` across all member repos in Spec §6 |
| mechanics | major | Persist `outcome: 'started'` before GitHub preflight so hub restart during preflight is caught | upheld | Persisted `outcome: 'started'` before preflight in Spec §3 |
| mechanics | major | Branch deletion must apply only to PRs merged by this run, matching `auto-merge.js:67-70,95-99` (exact head ref on head repo) | upheld | Restricted branch deletion to PRs merged by this run using `auto-merge.js:67-70,95-99` in Spec §3 |
| mechanics | major | Same-head `done` replay must not swallow intentional updates to `note`, `can_do`, `left_as_is`, `verified`, or `verification` | upheld | Restricted idempotent replay to identical normalized `done` payloads in Spec §3 |
| mechanics | major | First lead start with lost HTTP reply before hub saves `thread.worktree` (`machine/service.js:839-845`) | upheld | Specified idempotent `attempt_id` lookup returning `{ worktree, repos, primary_worktree }` in Spec §2 |
| mechanics | major | Remote-machine live artifact read route (`viewer/pages/diagram.js:16-29`) | declined | Pre-existing single-repo behavior: `viewer/pages/diagram.js:23-29` builds `/wheelchair/?path=<ctx.worktree>/...` on the hub for single-repo threads too and has no remote live-artifact route; out of scope for multi-repo |
| mechanics | major | Pass one generated, filtered MCP config to Claude `--mcp-config` instead of raw `.mcp.json` (`machine/service.js:1064-1099`) | upheld | Passed generated filtered config (including Windows skips/wrappers) via Claude `--mcp-config` in Spec §4 |
| mechanics | major | Protocol update omitted `protocol/app/designer.md:25-28` (writes mockups relative to cwd and calls bare `wc.js git commit`) | upheld | Added `protocol/app/designer.md` to Spec §6 |
| mechanics | minor | Synchronous relay turns `504` into `503` unreachable (`machine/service.js:2553-2556`) | upheld | Returned `422` timeout message on 20 s deadline so relay preserves it to `card.js` in Spec §3 |
| mechanics | minor | `wc.js diff size` scout loop should emit absolute member worktree paths (`viewer/app/wc.js:149-153`) | upheld | Emitted absolute worktree paths in scout loop in Spec §2 & §6 |

### Round 6 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Spec §2–§6 and Decision Log updated with all 15 Round 5 fixes (see Round 5 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `lead.md` Making the pull request mergeable steps 0–8 and step 8.1 multi-PR push/poll/repair/closed/missed-merge rules unspecified | upheld | Added multi-PR push, shared 30-min window, `pr-wait.py` loop, per-repo repair, closed, and missed-merge rules in Spec §6 |
| intent | minor | `protocol/app/reviewer.md` omitted from §6 (reads `<primary>/docs/plans/` and judges per-repo law) | upheld | Added `reviewer.md` to Spec §6 |
| mechanics | major | First-lead start with lost HTTP reply before hub saves `thread.worktree` leaves no recovery when `attempt_id` is absent | upheld | Made both `attempt_id` replay and fresh Restart lead adopt deterministic `<stateDir>/workspaces/<thread-id>/` when present in Spec §2 |
| mechanics | blocking | Dependent stub can wait forever if a PR merges before first `done` and misses commits (`lead.md:773-781`, `pollWaiting`) | upheld | Used `depends_on_parent: false` for missed-merge stubs before `done` and added `pollWaiting` open-PR fallback when `done.prs` is absent in Spec §3 & §6 |
| mechanics | major | Generated MCP config must preserve `primary_worktree` as `cwd` for ordinary stdio servers on Claude and Codex, including account switch | upheld | Resolved relative stdio `command` paths and set `cwd: session.primary_worktree` (Codex `cwd` / Claude wrapper) on start and account switch in Spec §4 |
| mechanics | major | Ordered auto-merge needs a thread-wide mutex so a reordered `done` + `check` cannot overlap an in-flight merge | upheld | Added in-memory per-thread serialization in `auto-merge.js` in Spec §3 |
| mechanics | major | `done` gate does not compare PR head against unpushed local worktree commits (`pr-gate.js:8-15`) | declined | Pre-existing single-repo behavior: `viewer/app/pr-gate.js:8-30` validates GitHub PR readiness at `done.head` without comparing against unpushed local commits; `changed-repos` already ensures every changed repo is listed |
| mechanics | major | Retaining member worktrees after failed WIP commit doesn't add UI Archive retry (`threads.js:267-294`) | declined | Pre-existing single-repo behavior: `viewer/app/threads.js:267-284` blocks UI archiving only for `rebase in progress` or `uploads_removed === false`; multi-repo matches single-repo retention |

### Round 7 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:**
- Spec §2–§6 updated with all 6 Round 6 fixes (see Round 6 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `pollWaiting` no-`done.prs` fallback ("once none remain open") unblocks before PRs open or after closed PRs (`threads.js:576-582`) | upheld | Required at least one `MERGED` PR and zero `OPEN` PRs across `parent.multi_repo.repos` in Spec §3 |
| intent | minor | Missed-merge / closed-PR stubs with `depends_on_parent: false` can fail alias validation if group was edited | upheld | Made commit-bearing stubs (`commits` non-empty) inherit `parent.multi_repo` in Spec §3 |
| mechanics | blocking | `pollWaiting` no-`done.prs` fallback unblocks before PRs open or after closed PRs | upheld | Required >=1 `MERGED` and 0 `OPEN` PRs across `parent.multi_repo.repos` in Spec §3 |
| mechanics | major | Restart lead adopting `<stateDir>/workspaces/<thread-id>/` must first stop any live `wc-<thread-id>-lead` on machine | upheld | Required stopping any live `wc-<thread-id>-lead` before adopting workspace in Spec §2 |
| mechanics | major | In-memory auto-merge queue leaves queued second `check` without a durable `started` record across hub restart | upheld | Persisted `outcome: 'started'` before awaiting the per-thread queue in Spec §3 |
| mechanics | major | Shared 30-minute PR readiness window needs bounded multi-PR polling instead of sequential 10-min `pr-wait.py` calls | upheld | Extended `viewer/app/pr-wait.py` to poll multiple `<pr-url>@<pushed-commit>` pairs per 60-s tick against the shared window in Spec §6 |
| mechanics | major | Commit-bearing independent stubs need source repo binding from `parent.multi_repo` | upheld | Made all commit-bearing stubs inherit `parent.multi_repo` in Spec §3 |
| mechanics | major | Sub-lead "Defer them and finish" restart recovery (`sub-lead.md:43,342`) needs persisted per-repo target commit map | upheld | Persisted per-repo target commit map in Log and required every member `HEAD` to match in Spec §6 |
| mechanics | minor | Clarify stdio MCP `command` resolution: only path-containing relative commands (with `/`) resolve against `primary_worktree`; bare names still use `PATH` | upheld | Clarified `/` relative command vs bare `PATH` executable resolution in Spec §4 |

### Round 8 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:**
- Spec §2–§6 updated with all 9 Round 7 fixes (see Round 7 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Sub-lead "Defer them and finish" recovery dropped primary-repo `docs/plans/`-only descendant allowance (`sub-lead.md:46-47`) | upheld | Allowed primary repo `HEAD` to be `docs/plans/`-only descendant of target while secondary repos require exact match in Spec §6 |
| intent | minor | Add `node --test viewer/test/pr-wait.test.js` to Spec §8 for `pr-wait.py` backward-compatibility | upheld | Added `node --test viewer/test/pr-wait.test.js` to Spec §8 |
| intent | minor | Reword `pollWaiting` wording ("matching single-repo") since single-repo stays unchanged | upheld | Clarified single-repo `pollWaiting` stays unchanged and multi-repo waits for `done.prs` in Spec §3 |
| mechanics | blocking | Sub-lead "Defer them and finish" recovery must allow `docs/plans/`-only descendant on primary repo | upheld | Allowed primary-repo `docs/plans/`-only descendant in Spec §6 |
| mechanics | major | Restart lead adoption must stop all live lead sessions for the thread (`wc-<thread-id>-lead` and `wc-<thread-id>-lead-*`) | upheld | Required stopping all live lead sessions (`wc-<thread-id>-lead` and numbered replacements) before adoption in Spec §2 |
| mechanics | major | `pollWaiting` no-`done.prs` fallback can unblock while repo B hasn't opened or closed without merging | upheld | Cut no-`done.prs` auto-unblock: multi-repo dependent stubs wait until `parent` posts `done.prs` and all entries merge in Spec §3 |
| mechanics | major | Multi-PR `pr-wait.py` omitted `OPEN` PR `head changed` stop condition (`pr-wait.py:28`) | upheld | Added `OPEN` with `head changed` stop condition naming the affected `<pr-url>` in Spec §6 |
| mechanics | major | Metadata-only `done` repost with same composite `head` shouldn't halt an active auto-merge run (`auto-merge.js:114`) | upheld | Checked `latest.head === head` (matching `auto-merge.js:114`) in per-PR auto-merge loop in Spec §3 |
| mechanics | major | Deleted multi-repo groups reappear in `previous` folder discovery (`routes.js:336`, `new.js:185`) | upheld | Filtered `"multi:*"` synthetic keys out of `previous` folder discovery in Spec §1 |
| mechanics | minor | Add `node --test viewer/test/pr-wait.test.js` to Spec §8 | upheld | Added to Spec §8 |

### Round 9 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:**
- Spec §1–§8 updated with all 10 Round 8 fixes (see Round 8 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | False citation `auto-merge.js:114` for `latest.head === head` per-PR halt (`auto-merge.js:84,106`) | upheld | Fixed citation to `auto-merge.js:84,106` and noted halt-on-newer-done is new for multi-PR in Spec §3 |
| mechanics | blocking | Same-head `done` repost withdrawing verification while ordered merge is in flight | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-9`) |
| mechanics | blocking | Multi-PR wait step 4 exit 0 (PR merged at another SHA containing pushed commits) unspecified | upheld | Specified adopting `<merged>` SHA for that repo and continuing to wait for remaining PRs in Spec §6 |
| mechanics | major | Lost first-start reply + Restart lead during the seconds before tmux launches | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-9`) |
| mechanics | major | Restart recovery with mixed `CLOSED` + `OPEN` PRs ambiguous | upheld | Specified: all `CLOSED` -> nothing to do; mixed `CLOSED` + `OPEN`/`MERGED` -> stop and ask user (never resume partial set) in Spec §6 |
| mechanics | major | Sub-second `pollWaiting` race if parent posts a new `done` during `gh pr view` | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-9`) |
| mechanics | major | `merged` card poller deduplicating by `merge_noticed_url` misses an after-done fix adding a PR in a secondary repo | upheld | Deduplicated multi-repo merge notices by `done.head` (full `done.prs` composite head) in Spec §3 |
| mechanics | minor | `views.js:43-48,119-136` `readStatus` lookup omitted from `primaryRepo(thread)` routing list | upheld | Added `views.js:43-48,119-136` (`readStatus`) to `primaryRepo(thread)` routing in Spec §2 |

### Round 10 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 9:**
- Spec §2, §3, §6 and Accepted Risks updated with Round 9 fixes (see Round 9 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Once every entry in `done.prs` is `MERGED`, any fix should become a stub (never reopening a fully merged thread with a new untouched-repo PR) | upheld | Added all-`MERGED` -> stub rule in Spec §6 step 9 (untouched-repo in-place fixes only while >=1 PR is `OPEN`) |
| mechanics | major | Restart missing a new secondary PR opened after `done` if it already merged externally before `done` and default branch was fetched | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-10`) |
| mechanics | major | Older `merged` card offering Archive while a follow-up PR is open | upheld | Eliminated by Spec §6 step 9 all-`MERGED` -> stub rule (a `merged` card only posts once all PRs merge, after which no in-place fixes occur) |
| mechanics | major | Step 4 adopting `<merged>` SHA should fast-forward `<workspace>/<alias>` before any further workspace verification | upheld | Added `wc.js git merge --repo <alias> --ff-only <merged>` on step 4 exit 0 in Spec §6 |
| mechanics | major | Step 4 exit 1 (missed merge) ending wait while sibling PRs are still open leaves sibling PRs unaccounted for | upheld | Posted a `needs` card listing still-open sibling PRs alongside the missed-merge stub in Spec §6 |
| mechanics | major | Machine crash during sequential first-start creation can leave partial workspace; adoption must verify every member checkout | upheld | Applied member-by-member verification/creation to first-start adoption in Spec §2 |
| mechanics | major | Restart recovery must check tracked edits before accepted-`done` or all-`CLOSED` exits (`lead.md:818-824`) | upheld | Moved tracked-edits check first in multi-repo restart recovery in Spec §6 |

### Round 11 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 10:**
- Spec §2, §6, and Accepted Risks updated with Round 10 fixes (see Round 10 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `done.head` dedupe on `merged` card no longer needed after Round 10's all-`MERGED` -> stub rule | upheld | Reused existing `merge_noticed_url` dedupe in Spec §3 |
| mechanics | major | Last old PR merging externally during an in-progress after-done fix opening a new secondary PR | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-11`) |
| mechanics | major | Machine crash mid-`git worktree add` leaving half-written member directory | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-11`) |
| mechanics | major | Single-repo `permit` branch-ownership check (`cards.js:23,50`, `threads.js:405`) misses branches owned by multi-repo member repos | upheld | Extended single-repo `permit` branch-ownership check to inspect active multi-repo threads' `multi_repo.repos` in Spec §3 |
| mechanics | major | Antigravity stdio MCP config (`connectors/agy/machine.js:100`) also needs `primary_worktree` `cwd` wrapper | upheld | Added Antigravity (`connectors/agy/machine.js:100`) to stdio `cwd` wrapper rule in Spec §4 |
| mechanics | minor | `protocol/app/cards-lead.md` update omitted `merged.prs` and all-PR completion rule (`cards-lead.md:175`) | upheld | Added `merged.prs` and all-PR completion rule to `cards-lead.md` list in Spec §6 |

### Round 12 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 11:**
- Spec §3, §4, §6, and Accepted Risks updated with Round 11 fixes (see Round 11 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Single `donePr(thread)` callers (`handoff.js:113`, `threads.js:534`, `chat.js:146,158`, `project-lead-actions.js:34-36`, `peers.js:62`) need a shared `donePrs(thread)` / `primaryDonePr(thread)` helper | upheld | Added `donePrs(thread)` + `primaryDonePr(thread)` and listed all five callers in Spec §3 |
| mechanics | major | `pollMerged` must re-check `latest.head === polledHead` under the thread lock before posting `merged` | upheld | Added `latest.head === polledHead` lock re-check in `pollMerged` in Spec §3 |
| mechanics | major | Project lead `outsideUrls` (`project-lead-actions.js:32-46`) must include every entry in `done.prs` | upheld | Wired `outsideUrls` through `donePrs(thread)` in Spec §3 |
| mechanics | major | `threadWorktree` detection (`machine/service.js:771,800,989`, `sessions.js:175`) must recognize multi-repo workspace roots so `project_tools.problems` publishes | upheld | Updated `threadWorktree` detection to recognize `<stateDir>/workspaces/<thread-id>/` and `primary_worktree` in Spec §4 |
| mechanics | major | Remove unspecified "unless forced" exception from `worktree-remove` (`machine/service.js:1823`, `sub-lead.md:200`) | upheld | Removed "unless forced"; always refuse unmerged worker branches in Spec §2 |
| mechanics | minor | Add `project-mcp-agy.test.js` and `app-permit.test.js` to Spec §8 targeted validation | upheld | Added both commands to Spec §8 |

### Round 13 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 12:**
- Spec §2, §3, §4, and §8 updated with Round 12 fixes (see Round 12 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Drop worker branch deletion from multi-repo `worktree-remove` to match single-repo `machine/service.js:1815-1830` | upheld | Removed branch deletion; track `worktree_removed` per member only in Spec §2 |
| intent | minor | Fix citation `machine/service.js:1823` -> `1826` (merge check against caller's `HEAD`) | upheld | Updated citation to `machine/service.js:1826` in Spec §2 |
| intent | minor | Extend `donePr`'s existing signature (`includeReplaced`, `valid`, `thread.imported`) instead of replacing it | upheld | Extended `donePr(thread, opts)` and added companion `donePrs(thread, opts)` in Spec §3 |
| intent | minor | Clarify `peers.js:62` keeps `currentDone(thread)?.pr_url` for single-repo and falls back to `prs` for multi-repo | upheld | Clarified single-repo vs multi-repo `peers.js:62` behavior in Spec §3 |
| mechanics | major | Preserve `thread.imported.pr_url` fallback and single-repo `pollMerged` URL check; apply composite-head lock check only to multi-repo | upheld | Preserved single-repo `donePr`/`pollMerged` unchanged and applied composite-head lock check to multi-repo in Spec §3 |
| mechanics | major | Project Lead `outsideUrls` must include every stored PR URL across all `done` cards (including earlier/replaced ones) | upheld | Extended `outsideUrls` to collect PR URLs across all `done` cards on outside threads in Spec §3 |
| mechanics | major | Include `settings.multi_repo_projects` keys in `knownProjects` so newly created groups can be picked in Behavior template Scope before first thread starts | upheld | Added `"multi:<id>"` keys to `knownProjects` (`routes.js:665-695`, `settings.js:450-454`) in Spec §1 |
| mechanics | minor | Deliver skipped-secondary-repo tool notices per-session so worker/verifier checkouts also surface them | upheld | Delivered skipped-secondary notices on per-session `project_tools.problems` in Spec §4 |
| mechanics | minor | Expose closed PR link(s) on waiting dependent stubs (`waiting_closed_prs`) alongside "Start now anyway" | upheld | Recorded `waiting_closed_prs` in `pollWaiting` and displayed on `thread.js:700-723` in Spec §3 |
| mechanics | minor | Add `app-handoff-restart.test.js`, `app-merged.test.js`, `project-lead.test.js`, and `project-tools-state.test.js` to Spec §8 | upheld | Added all four existing suites to Spec §8 |

### Round 14 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 13:**
- Spec §1–§4 and §8 updated with Round 13 fixes (see Round 13 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `projectLabel` (`viewer/pages/settings.js:1402-1405`) displays `"multi:<id>"` instead of `multi_repo_projects[].name` in Behavior template Scope | upheld | Updated `projectLabel` to display `multi_repo_projects[].name` in Spec §1 |
| intent | minor | `outsideUrls` multi-done collection should apply to outside multi-repo threads only so single-repo stays identical (Decision #3) | upheld | Scoped all-`done` PR URL collection in `outsideUrls` to outside multi-repo threads in Spec §3 |
| intent | minor | Drop `waiting_closed_prs` to match single-repo plain waiting + "Start now anyway" (avoids stale closed links) | upheld | Removed `waiting_closed_prs` to match single-repo behavior in Spec §3 |
| intent | minor | Fix citation `machine/service.js:1826` -> `1825` for merge check (`:1826` is `git worktree remove`) | upheld | Fixed citation to `:1825` / `:1826` in Spec §2 |
| mechanics | major | Restart recovery must check for missing PRs on changed member repos before taking the all-`CLOSED` exit | upheld | Moved missing-PR check before the all-`CLOSED` exit in Spec §6 |
| mechanics | minor | Emit skipped-secondary-repo tool notices via `project_tools.skipped` (`sessions.js:154-179,289,465,786`) so hub rebuild preserves them across start, retry, and account switch | upheld | Routed skipped-secondary notices through `project_tools.skipped` in Spec §4 |
| mechanics | minor | `waiting_closed_prs` render dependency / clearing on PR reopen | upheld | Eliminated by removing `waiting_closed_prs` to match single-repo in Spec §3 |
| mechanics | minor | Filter historical deleted `"multi:*"` keys from `projects.json` out of `knownProjects` while preserving existing template assignments | upheld | Filtered historical `"multi:*"` keys out of `knownProjects` in Spec §1 |
| mechanics | minor | Add `node --test viewer/test/app-settings.test.js` to Spec §8 targeted validation | upheld | Added `viewer/test/app-settings.test.js` to Spec §8 |

### Round 15 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 14:**
- Spec §1–§4, §6, and §8 updated with Round 14 fixes (see Round 14 table).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `project_tools.skipped` does not exist; append skipped-secondary notices to existing `folder` problems list (`machine/service.js:1021`, `sessions.js:155,174`) | upheld | Switched to existing `folder` problems list (`machine/service.js:1021`) in Spec §4 |
| mechanics | major | `project_tools.skipped` does not exist in snapshot/rebuild (`sessions.js:154,175`) | downgraded | Downgraded to minor (worst outcome is a missing diagnostic notice for skipped secondary-repo tools, never losing user work or a decision) and fixed in Spec §4 to append to existing `folder` list (`machine/service.js:1021`) |
| mechanics | major | Machine crash between two worktree-creation steps followed by Archive without restarting | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-15`) |
| mechanics | major | Hub crash in milliseconds between saving group deletion and machine stop call returning | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-15`) |
| mechanics | minor | Include `projects`/`multi_repo_projects` in Settings render signature (`viewer/pages/settings.js:163,247`) and add `app-settings.spec.js` to §8 | upheld | Updated Spec §1 render signature and added `app-settings.spec.js` to Spec §8 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1a | Machine multi-repo endpoints, workspace lifecycle, git boundary, cleanup, archive, Try refusal (`tricky`) | `machine/lib/multi-repo.js`, `machine/service.js`, `machine/lib/projects.js`, `machine/lib/try.js`, `machine/AGENTS.md`, `machine/test/multi-repo-workspace.test.js` | standard (`gpt-6.1-terra`, effort `xhigh`: retry after partial attempt 1) | `wc-8dde1d84ec1a-worker-6` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js` | done |
| T1b | Machine multi-repo project-lead clones, primary-only tools/keys/MCP wrappers, connectors, Windows refusal (`tricky`) | `machine/service.js`, `machine/lib/project-lead.js`, `machine/lib/project-tools.js`, `machine/lib/win.js`, `connectors/{claude,codex,agy}/machine.js`, `machine/AGENTS.md`, `machine/test/{multi-repo-workspace,project-mcp-agy,project-tools-state}.test.js` | standard (`gpt-6.1-terra`) | `wc-8dde1d84ec1a-worker-7` | `bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/project-mcp-agy.test.js machine/test/project-tools-state.test.js` | done |
| T2 | Multi-PR `pr-wait.py` and Protocol docs (`protocol/app/`) | `viewer/app/pr-wait.py`, `viewer/test/pr-wait.test.js`, `protocol/app/{cards,cards-lead,lead,sub-lead,worker,reviewer,verifier,mapper,designer,project-lead,repo-law}.md`, `viewer/test/protocol-rules.test.js` | standard (`gpt-6.1-terra`) | `wc-8dde1d84ec1a-worker-2` | `node --test viewer/test/pr-wait.test.js viewer/test/protocol-rules.test.js` | done |
| T3 | Hub multi-repo model, storage, API routes, session launch, CLI (`wc.js`, `card.js`), and primary-repo routing | `viewer/app/{multi-repo,settings,state,routes,sessions,wc,card,views,documents,remote-plan}.js`, `viewer/AGENTS.md`, `viewer/test/app-settings.test.js` | standard (`gpt-6.1-terra`, effort `xhigh`: retry after partial attempt 1) | `wc-8dde1d84ec1a-worker-5` | `node --test viewer/test/app-settings.test.js` | done |
| T4 | Hub multi-PR `done`, PR gate, ordered auto-merge, `merged`, stubs, `permit`, handoff refusal, project-lead, assistant, peers, and hub tests (`tricky`) | `viewer/app/{cards,pr-gate,auto-merge,threads,chat,handoff,hub,routes,project-lead,project-lead-actions,assistant-actions,peers}.js`, `viewer/test/{multi-repo-projects,app-permit,app-handoff-restart,app-merged,project-lead}.test.js` | standard (`gpt-6.1-terra`, effort `xhigh`: retry after `/v1/plan-files` addition & partial attempt 1) | `wc-8dde1d84ec1a-worker-9` | `node --test viewer/test/multi-repo-projects.test.js viewer/test/app-permit.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-merged.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js` | done |
| T5 | Multi-repo UI across Projects, New thread, Threads, Thread, Settings, Project tools, Diagram, and Picture pages | `viewer/pages/{projects.html,projects.js,threads.html,threads.js,new.js,thread.html,thread.js,settings.js,project-tools.js,diagram.js,picture.js,app.css}`, `viewer/test/{app-multi-repo,app-settings,browser}.spec.js` | standard / claude (`claude-sonnet-5-5`) | `wc-8dde1d84ec1a-worker-10` | `npm --prefix viewer run test:browser -- app-multi-repo.spec.js browser.spec.js app-settings.spec.js` | done |

## Log

- 2026-11-29: `IDEA.md` confirmed; `PLAN.md` created; overlap check via `wc.js session leads` found no overlapping threads (`494e1f67881f` is Antigravity aside support).
- 2026-11-29: All open questions and mockups settled; second overlap check via `wc.js session leads` found no overlapping threads (`aac67062aeef` graph layout, `494e1f67881f` Antigravity asides). Set `status: ready-for-review` and launched Round 1 review.
- 2026-11-29: Triaged Round 1 (24 findings, all upheld; cut multi-repo Try via Decision #13), updated Spec, and launched Round 2 review.
- 2026-11-29: Triaged Round 2 (20 upheld, 1 rare-path accepted-risk; cut hub-restart auto-resume and scoped out Windows bridge via Decision #14), updated Spec, and launched Round 3 review.
- 2026-11-29: Triaged Round 3 (13 upheld, 1 rare-path accepted-risk; cut cross-repo tool merging via Decision #15), updated Spec, and paused at the 3-round review budget to ask the user whether to run another review pass or talk through the remaining areas.
- 2026-11-29: User chose "Run another review pass" (review budget reset); launched Round 4 review.
- 2026-11-30: Triaged Round 4 (11 findings, all upheld), updated Spec, and launched Round 5 review.
- 2026-11-30: Triaged Round 5 (15 upheld, 1 declined) and Round 6 (6 upheld, 2 declined); user chose "Run one more review pass" (review budget reset) and launched Round 7 review.
- 2026-11-30: Triaged Round 7 (9 upheld), Round 8 (10 upheld), and Round 9 (5 upheld, 3 rare-path accepted risks); user chose "Run one more review pass" (review budget reset) and launched Round 10 review.
- 2026-11-30: Triaged Round 10 (6 upheld, 1 rare-path), Round 11 (4 upheld, 2 rare-paths), and Round 12 (6 upheld, 0 blocking); user chose "Run one more review pass" (review budget reset) and launched Round 13 review.
- 2026-11-30: Triaged Round 13 (10 upheld), Round 14 (9 upheld), and Round 15 (clean: 0 blocking/major upheld, 3 minor resolved, 2 rare-path accepted risks). Added Spec Mermaid diagram, set `status: approved`, ran Ready check (`session list` ok, `codex/preflight.sh` fresh 86h remaining), and posted `approval` card.
- 2026-11-30 — Choice: T2, `viewer/app/pr-wait.py`: use `STOP: <url>: <reason>` for multi-PR failures and `STOP: ready or merged` for successful completion.
- 2026-11-30 — T2 accepted (band: scout): merged `wc-8dde1d84ec1a-w2` (`5d39d766`), 64/64 tests passing in `pr-wait.test.js` and `protocol-rules.test.js`.
- 2026-11-30 — Choice: T3, `viewer/app/multi-repo.js`: `parseQualifiedCommit` returns `{ repo, commit }` or `null` for an invalid value; explicit aliases are reserved before assigning defaults.
- 2026-11-30 — Choice: T3, `viewer/app/wc.js`: if a workspace is detected without `WHEELCHAIR_PRIMARY_WORKTREE`, use the current member checkout as primary, or the first detected member when called at workspace root; reject duplicate `--repo` flags.
- 2026-11-30 — Choice: T3, `viewer/app/card.js`: `done.prs` forbids extra keys beyond `repo`, `pr_url`, `head` and requires at least 1 entry.
- 2026-11-30 — T3 accepted (band: bigger-scout): merged `wc-8dde1d84ec1a-w5` (`23bd2b10`), 32/32 tests passing in `app-settings.test.js`.
- 2026-11-30 — Choice: T1a, `machine/lib/multi-repo.js`: replace unsupported default-alias characters with `-` and fall back to `repo` when the result is `.` or `..`.
- 2026-11-30 — Choice: T1a, `machine/service.js`: keep a dirty detached verifier checkout during archive rather than discarding it or creating a WIP commit on a detached checkout.
- 2026-11-30 — T1a accepted (band: self): merged `wc-8dde1d84ec1a-w6` (`410258ce`), 16/16 tests passing in `multi-repo-workspace.test.js` and `name-guard.test.js`.
- 2026-11-30 — Choice: T1b, `machine/lib/project-lead.js`: compare the clone origin as a resolved local filesystem path when deciding whether to replace it.
- 2026-11-30 — T1b accepted (band: self): merged `wc-8dde1d84ec1a-w7` (`8b03ab36`), 34/34 tests passing across `multi-repo-workspace.test.js`, `name-guard.test.js`, `project-mcp-agy.test.js`, and `project-tools-state.test.js`.
- 2026-11-30 — Choice: T4, `viewer/app/auto-merge.js`: treat an unparseable merge response as an unknown outcome and re-query the pull request.
- 2026-11-30 — Choice: T4, `viewer/app/threads.js`: group cherry-pick commands by alias while retaining the order of commits within each alias.
- 2026-11-30 — T4 accepted (band: self): merged `wc-8dde1d84ec1a-w9` (`dd35a737`), 130/130 tests passing across `multi-repo-projects.test.js`, `app-permit.test.js`, `app-handoff-restart.test.js`, `app-merged.test.js`, `project-lead.test.js`, and `app-settings.test.js`.
- 2026-11-30 — Choice: T5, `viewer/pages/new.js`: host shared create/edit sheet (`window.MultiRepoSheet`) in `new.js` loaded by `projects.html`; list multi-repo projects last in New thread picker and disable Import when a group is picked; manual picker refuses `~` paths while Scan accepts them and adds all unadded found repos.
- 2026-11-30 — Choice: T5, `viewer/pages/projects.js` & `projects.html`: show `"3 repos · machine"` under group name in sidebar, "+ Multi-repo project" button label (accessible name "New multi-repo project"), inline confirmation for Delete group beside Manage repos, hide single-project Remove section.
- 2026-11-30 — Choice: T5, `viewer/pages/thread.js`, `threads.js`, `settings.js`: hide single "Pull request #n" header link on multi-repo threads; derive PR row status from merged notice / auto-merge record else Ready for first unmerged and Waiting for rest; display Export reason above chat and disabled Try panel in desktop side column (hidden on phone without files); show "A deleted multi-repo project" for deleted groups in template scope.
- 2026-11-30 — T5 accepted (band: self): merged `wc-8dde1d84ec1a-w10` (`d0d50d48`), posted 3 mockup-compared screenshots, fixed `multi-repo-flow.json` layout, `agents.js`, `assistant-popup.js`, and `viewer/AGENTS.md`.
- 2026-11-30 — Choice: R2, `viewer/pages/thread.js`: a `merged` card marks just the PRs it lists, and all three merge sources (`merged` card, auto-merge record, `thread.pr_states`) are combined.
- 2026-11-30 — R2 accepted (band: scout): merged `wc-8dde1d84ec1a-w12` (`927c12b5`), 22/22 passed in `app-multi-repo.spec.js` across Chromium and Firefox; removed unused `.mr-remove` CSS rule and posted updated Create-sheet screenshot.
- 2026-11-30 — Choice: R1, `viewer/app/pr-wait.py`: permit fractional `WC_PR_WAIT_CALL_TIMEOUT` values for fast timeout tests, with a 0.01-second minimum.
- 2026-11-30 — R1 accepted (band: scout): merged `wc-8dde1d84ec1a-w11` (`09648dee`), 134/134 node tests and 18/18 machine tests passed.
- 2026-11-30 — R3 accepted (band: scout): merged `wc-8dde1d84ec1a-w13` (`1d574ef8`), 33/33 tests passed in `app-settings.test.js`.
- 2026-11-30 — Choice: R4, `viewer/pages/thread.js`: a PR after a closed PR stays `Waiting` rather than being promoted to `Ready`; inline bad-color styles are applied alongside the `bad` class; `pr_states` is included in card and chat redraw signatures.
- 2026-11-30 — R4 accepted (band: scout): merged `wc-8dde1d84ec1a-w14` (`66478b66`), 24/24 tests passed in `app-multi-repo.spec.js` across Chromium and Firefox.
- 2026-11-30 — R5 accepted (band: scout): merged `wc-8dde1d84ec1a-w15` (`e049eff7`), 160/160 tests passed across `multi-repo-projects.test.js`, `app-permit.test.js`, `project-lead.test.js`, `app-settings.test.js`, and `protocol-rules.test.js`.
