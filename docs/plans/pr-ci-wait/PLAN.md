---
slug: pr-ci-wait
status: verifying
created: 2026-12-01
---

# Skip the 5-minute PR wait on repos without CI

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None.)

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
| 4 | Multi-repo projects use per-repo evaluation in `Auto` mode (each changed repo checks its own workflow files and learned CI state) and one group-level override (`Auto` / `Wait 5 min` / `No wait`) on the Projects page keyed by `multi:<id>`. | Matches how Verification works on the Projects page while handling mixed-CI multi-repo projects automatically. | user |
| 5 | Store learned CI state (`project_ci_seen`) keyed by normalized repository path (never `multi:<id>`), separate from the user override (`project_pr_ci_wait`). | Lets each member repo in a multi-repo project track CI independently and share learned state if also used standalone, without overwriting the user's explicit override. | defaulted |
| 6 | Keep `pr-wait.py` backward-compatible: omitting `--no-checks-wait` defaults to `wait` (existing 300-second wait). | Prevents breaking existing callers, older hubs, or existing `pr-wait.test.js` fixtures. | defaulted |
| 7 | Record `project_ci_seen` best-effort whenever the hub observes a non-empty `statusCheckRollup` in `pr-gate.js` (`hub.js` `done` card check) or `auto-merge.js`, whether the check passed or failed; failures to persist `project_ci_seen` never block `done` or auto-merge. | Captures external CI even on a first PR whose checks are still running/failing or appear after `done`, without adding any new failure mode to PR completion. | defaulted |
| 8 | Supersedes D2/D7 on `pr-gate.js`, `pr-wait.py`, and `threads.js`: (a) both `pr-gate.js` and `pr-wait.py` require zero failed or pending checks in `statusCheckRollup` even when `mergeStateStatus` is `CLEAN` or `HAS_HOOKS`, honoring IDEA.md's constraint; (b) `checkPr` returns `has_checks` while `judgePr` keeps its `{ ok, reason }` shape; (c) `threads.js` (`pollMerged`) also requests `statusCheckRollup` alongside `state` and records `project_ci_seen` so external CI is learned even when `auto_merge` is off. The 30-minute window, 60-second poll interval, and auto-merge's 2-minute check window remain unchanged. | Fixes Round 1 findings M1, M2, I1, I2 without adding extra GitHub API calls. | review-round-1 |
| 9 | Supersedes D7/D8 on CI-seen recording sites and clarifies `auto-merge.js`: (a) record `project_ci_seen` only in `threads.js` (`pollMerged`, which already polls every accepted unmerged `done` PR every 60s whether `auto_merge` is on or off) and on refused `done` cards in `hub.js` (only when `view` matches the thread's branch, base, and head), dropping redundant recording in `auto-merge.js` and on accepted `done` cards in `hub.js`; (b) because `auto-merge.js` calls `judgePr`, tightening `judgePr` intentionally also prevents auto-merge from merging a `CLEAN`/`HAS_HOOKS` PR while checks are failing or pending; (c) already-`MERGED` PRs remain exempt in `pr-gate.js` and `pr-wait.py`. | Simplifies CI learning, keeps `settings.update` off the `done` acceptance path, and aligns `auto-merge.js` and `MERGED` behavior with IDEA.md. | review-round-2 |

## Spec

### Overview

Replace the unconditional 5-minute no-checks wait in pull request readiness polling with a per-project setting (`auto`, `wait`, `no-wait`, defaulting to `auto`). In `auto` mode, a repository waits 5 minutes on an empty `statusCheckRollup` if and only if:
1. `<repo-dir>/.github/workflows/` contains at least one `.yml` or `.yaml` file, **or**
2. The hub has previously observed a non-empty `statusCheckRollup` on a PR for that repository (`project_ci_seen`).

Otherwise, when GitHub reports an open PR ready (`CLEAN`, `HAS_HOOKS`, or `BLOCKED` with no failed or pending checks) and `statusCheckRollup` is empty, `pr-wait.py` finishes immediately without waiting 300 seconds.

```mermaid
flowchart TD
  A["Lead pushes PR and reads project wait setting"] --> B{"Setting mode?"}
  B -- "Wait 5 min" --> W["Wait up to 5 min when GitHub reports no checks"]
  B -- "No wait" --> S["Skip 5-min empty-checks wait"]
  B -- "Auto" --> C{"Repo has .github/workflows/*.yml/.yaml or CI seen before?"}
  C -- "Yes" --> W
  C -- "No" --> S
  W --> D{"PR open with no failed/pending checks, or already merged?"}
  S --> D
  D -- "Yes" --> E["Lead posts Done"]
  E --> F["Hub merge poll reads PR state and checks every 60s"]
  F --> G{"Any CI check seen?"}
  G -- "Yes" --> H["Remember CI seen for that repo"]
  G -- "No" --> I["Keep polling until merged"]
```

### S1. Settings storage and HTTP API (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/API.md`)

1. **`viewer/app/settings.js`**:
   - Export `PR_CI_WAIT_MODES = ['auto', 'wait', 'no-wait']`.
   - Export `projectPrCiWaitFor(settings, project)`: normalizes `project` with `normalizeProjectPath(project)`; returns `'wait'` or `'no-wait'` if `settings?.project_pr_ci_wait` has that own property with that value, else `'auto'`.
   - Export `projectCiSeenFor(settings, repoPath)`: normalizes `repoPath` with `normalizeProjectPath(repoPath)`; returns `true` iff `Object.hasOwn(settings?.project_ci_seen || {}, normalized) && settings.project_ci_seen[normalized] === true`.
   - Export `recordProjectCiSeen(hub, repoPaths)`:
     - Normalizes each non-empty string in `repoPaths` via `normalizeProjectPath`, skips any key starting with `multi:`, and deduplicates.
     - Loads current settings (`await load(hub)`). If no normalized paths are missing from `current.project_ci_seen`, returns immediately without writing `settings.json` or bumping `settings_revision`.
     - Otherwise calls `await update(hub, (current) => { ... })` and sets each missing path to `true` via `Object.defineProperty(current.project_ci_seen, p, { value: true, writable: true, enumerable: true, configurable: true })`.
   - In `defaults()`: add `project_pr_ci_wait: {}` and `project_ci_seen: {}`.
   - In `normalize(saved)`:
     - `project_pr_ci_wait`: plain non-array object; keep only non-empty keys whose value is `'wait'` or `'no-wait'`, normalizing keys via `normalizeProjectPath(key)` and preferring an already-normalized key (`!Object.hasOwn(out, normalized) || key === normalized`), using `Object.defineProperty` to avoid prototype pollution.
     - `project_ci_seen`: plain non-array object; keep only non-empty keys (excluding `multi:*`) whose value is `true`, normalizing keys via `normalizeProjectPath(key)` using `Object.defineProperty`.
   - In `describe(hub)`: include `project_pr_ci_wait: settings.project_pr_ci_wait` and `project_ci_seen: settings.project_ci_seen`.

2. **`viewer/app/routes.js`**:
   - Add `PUT /settings/project-pr-ci-wait` matching `PUT /settings/project-verification`:
     - Read `project = normalizeProjectPath(body?.project)` and `mode = body?.mode`.
     - If `typeof project !== 'string' || !project || !settings.PR_CI_WAIT_MODES.includes(mode)`, throw `appError(400, 'invalid project or PR wait mode')`.
     - Call `settings.update(hub, (current) => { ... })`: if `mode === 'auto'`, `delete current.project_pr_ci_wait[project]`; else `Object.defineProperty(current.project_pr_ci_wait, project, { value: mode, writable: true, enumerable: true, configurable: true })`.
     - Return `200 { project, mode, project_pr_ci_wait: value.project_pr_ci_wait }`.
   - `GET /settings` automatically returns `project_pr_ci_wait` and `project_ci_seen` via `settings.describe(hub)`.

3. **`viewer/app/API.md`**:
   - Document `project_pr_ci_wait` and `project_ci_seen` on `GET /settings`.
   - Document `PUT /settings/project-pr-ci-wait`.
   - Update `POST /machine/session` (`list`) documentation to list `verification` and `pr_ci_wait`.

### S2. Done gate check enforcement and auto-learn CI observation (`viewer/app/pr-gate.js`, `viewer/app/hub.js`, `viewer/app/threads.js`)

1. **`viewer/app/pr-gate.js`**:
   - In `judgePr(view, thread, card)`:
     - Keep the return shape `{ ok: true }` / `{ ok: false, reason }` unchanged.
     - Keep already-`MERGED` PRs exempt (`if (view.state === 'MERGED') return { ok: true };` remains unchanged before check inspection, matching `protocol/app/lead.md`'s Merged rule).
     - For `OPEN` PRs, require `!checks.length` on `CLEAN` and `HAS_HOOKS` as well as `BLOCKED`: if `['CLEAN', 'HAS_HOOKS', 'BLOCKED'].includes(view.mergeStateStatus) && !checks.length`, return `{ ok: true }`. If `['CLEAN', 'HAS_HOOKS', 'UNSTABLE', 'BLOCKED'].includes(view.mergeStateStatus)` and `checks.length > 0`, return `refuse(\`checks not passed yet: ${checks.slice(0, 5).join(', ')}\`)`.
     - Note: because `viewer/app/auto-merge.js` calls `judgePr`, this intentionally also prevents auto-merge from merging a `CLEAN`/`HAS_HOOKS` PR while checks are failing or pending.
   - In `checkPr(thread, card)`:
     - Return `{ ...judgePr(view, thread, card), has_checks }` where `has_checks` is `true` only when `view` passed the PR identity checks (matching the thread's branch, `default_branch`, and `card.head` at `pr-gate.js:11-13`) AND `Array.isArray(view.statusCheckRollup) && view.statusCheckRollup.length > 0`; otherwise `false`.

2. **`viewer/app/hub.js` (`acceptCard` for refused `done` cards)**:
   - On refused `done` cards only (accepted `done` cards are observed off the request path by `pollMerged` in S2.3, keeping `settings.update` off the `done` acceptance response path):
     - Single-repo: if `!gate.ok` and `gate.has_checks`, call `await settings.recordProjectCiSeen(this, [thread.project]).catch(() => {})` before throwing `appError(422, gate.reason)`.
     - Multi-repo: if any `checkPr` result failed or a changed repo is missing, collect `member.path` for every entry whose `checkPr` result had `has_checks === true`; if non-empty, call `await settings.recordProjectCiSeen(this, seenPaths).catch(() => {})` before throwing `appError(422, ...)`.

3. **`viewer/app/threads.js` (`pollMerged`)**:
   - Change `gh pr view u --json state` (`threads.js:640`) to `gh pr view u --json state,statusCheckRollup`.
   - Use `Promise.allSettled` (or per-URL error handling) so that if one member's GitHub request fails on a multi-repo thread, CI observations from any successful sibling response are still recorded for that sweep, while keeping `pr_states` / `merged` card updates gated on every URL succeeding.
   - Parse each fulfilled response's `state` and `statusCheckRollup`. Collect repo paths for every URL whose `statusCheckRollup` is a non-empty array (`thread.project` for single-repo; for multi-repo, look up the `done.prs` entry matching `u` and its `member.path` from `thread.multi_repo.repos`).
   - If any repo paths were collected, call `await settings.recordProjectCiSeen(hub, seenPaths).catch(() => {})` (outside `hub.withThread`), even if the PR is not merged yet or another member's lookup failed.

### S3. Session delivery (`viewer/app/sessions.js`, `viewer/app/wc.js`)

1. **`viewer/app/sessions.js` (`sessionRequest` for `action === 'list'`)**:
   - Load `config = await settingsStore.load(hub)` once and compute `pr_ci_wait`:
     - `mode = settingsStore.projectPrCiWaitFor(config, thread.project)`.
     - If `thread.multi_repo` (multi-repo thread):
       - `ci_seen_repos = thread.multi_repo.repos.filter((r) => settingsStore.projectCiSeenFor(config, r.path)).map((r) => r.alias).sort()`.
       - `pr_ci_wait = { mode, ci_seen_repos }`.
     - Else (single-repo thread):
       - `pr_ci_wait = { mode, ci_seen: settingsStore.projectCiSeenFor(config, thread.project) }`.
   - Include `pr_ci_wait` in the returned object alongside `sessions`, `review_families`, and `verification`.

2. **`viewer/app/wc.js` (`session list` compact output)**:
   - Include `pr_ci_wait: response.pr_ci_wait` in the compact JSON object returned by `wc.js session list`.

### S4. Foreground PR poller (`viewer/app/pr-wait.py`)

1. **CLI arguments** (preserving full backward compatibility):
   - Optional leading flags (parsed before positional arguments):
     - `--no-checks-wait <auto|wait|no-wait>`: default `wait`. Any other value exits non-zero with an error message.
     - `--repo-dir <path>`: default `.` (current working directory). Used as the repo root in single-repo mode and as the parent workspace root (`<repo-dir>/<alias>`) in multi-repo mode.
     - `--ci-seen`: boolean flag (single-repo mode); marks that CI was previously seen for this repo.
     - `--ci-seen-repos <a,b>`: comma-separated repo aliases (multi-repo mode); empty segments ignored.
   - Positional arguments after flags:
     - Multi-repo: `<window-start> <pr-url>@<pushed-commit>[@<alias>] ...` (detected when `len(pos) >= 2 and '@' in pos[1]`). Each target splits into 2 parts `(url, pushed)` with `alias = None`, or 3 parts `(url, pushed, alias)`. Empty segments or >3 `@`-separated parts exit non-zero.
     - Single-repo: `<pr-url> <pushed-commit> <window-start>` (`len(pos) == 3`).
     - Any other positional count exits non-zero.

2. **Workflow file check helper `has_workflow_files(repo_dir)`**:
   - Inspects `os.path.join(repo_dir, '.github', 'workflows')`.
   - Returns `True` if that directory exists and contains at least one direct child entry whose name does not start with `.`, ends with `.yml` or `.yaml` (case-insensitive), and satisfies `os.path.isfile(os.path.join(workflows_dir, name))`.
   - On missing directory or `OSError`, returns `False`.

3. **Readiness and empty-wait decision per repo**:
   - Already-`MERGED` PRs remain exempt (unchanged): `pr-wait.py` continues to treat `MERGED` at the pushed commit as ready/merged without checking `statusCheckRollup`.
   - For `OPEN` PRs in both single-repo and multi-repo modes, `CLEAN`, `HAS_HOOKS`, and `BLOCKED` are ready only when `not failed and not pending` (matching `pr-gate.js` and IDEA.md's constraint).
   - `needs_empty_wait(mode, repo_dir, ci_seen, has_alias=True)`:
     - `mode == 'wait'` -> `True`
     - `mode == 'no-wait'` -> `False`
     - `mode == 'auto'`:
       - If `not has_alias` (multi-repo target passed without `@<alias>`) -> `True` (safe fallback).
       - Else -> `bool(ci_seen) or has_workflow_files(repo_dir)`.
   - When `needs_empty_wait` is `False`, a ready PR with empty `statusCheckRollup` is treated as ready immediately without waiting `time.time() - window_start >= 300`.
   - When `needs_empty_wait` is `True`, behavior is unchanged: waits until `checks` is non-empty OR `time.time() - window_start >= 300`.
   - In multi-repo mode, `needs_empty_wait` is evaluated **per repo**: a repo with CI waits for its checks (or 300s), while a no-CI sibling repo does not delay the set once its own PR is ready.

### S5. Projects page UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`)

1. **`viewer/pages/projects.html`**:
   - Inside `#panel-settings.proj-settings`, below the Verification default `<section class="proj-verify">`, add a second `<section class="proj-verify" aria-labelledby="pr-ci-wait-heading">`:
     - `<h2 id="pr-ci-wait-heading">PR checks wait</h2>`
     - `<p class="proj-hint">How the lead handles the 5-minute wait when GitHub reports no CI checks yet.</p>`
     - `<div class="box proj-verify-box">` containing:
       - `<div class="proj-verify-row">` with `<strong>No-checks wait</strong>`, `<span id="pr-ci-wait-status" class="note" role="status"></span>`, and `<div id="pr-ci-wait-modes" class="seg-radio" role="radiogroup" aria-labelledby="pr-ci-wait-heading">` with three radio buttons:
         - `data-value="auto"` ("Auto")
         - `data-value="wait"` ("Wait 5 min")
         - `data-value="no-wait"` ("No wait")
       - `.proj-legend` explaining each option plainly (Auto checks `.github/workflows` and previously seen CI; Wait 5 min always waits; No wait skips the 5-minute wait).
       - `<p id="pr-ci-wait-seen" class="proj-hint" hidden></p>`
       - `<p id="pr-ci-wait-shared" class="proj-hint" hidden></p>`

2. **`viewer/pages/projects.js`**:
   - Track `prCiWait = {}` (`settings.project_pr_ci_wait`) and `ciSeen = {}` (`settings.project_ci_seen`) alongside `verification`.
   - Generalize `inFlightVerificationWrites` to `inFlightProjectWrites` (shared by both `saveVerification` and `savePrCiWait`, both bumping `writeGen`) so background `loadSettings` polls never overwrite in-flight saves for either control.
   - `savedPrCiWait(path)` returns `Object.hasOwn(prCiWait, path) ? prCiWait[path] : 'auto'`.
   - `renderPrCiWait(catalog)`:
     - Updates `#pr-ci-wait-modes` buttons (`disabled = !settings`, `aria-checked`), `#pr-ci-wait-status`, and `#pr-ci-wait-shared` (same shared-path-across-machines message as `#verify-shared`).
     - Updates `#pr-ci-wait-seen`:
       - For a single-repo project: if `Object.hasOwn(ciSeen, path) && ciSeen[path] === true`, show `"CI checks were seen on this repo."` (`hidden = false`), else hide it.
       - For a multi-repo project (`selection.multi` / matching entry in `settings.multi_repo_projects`): find member repos whose normalized `repo.path` has `ciSeen[normalized] === true`; if any, show `"CI checks were seen on: <aliases>."` (`hidden = false`), else hide it.
   - `savePrCiWait(path, mode)`: same per-path serialized queue + ticket pattern as `saveVerification`, calling `PUT ${API}/settings/project-pr-ci-wait` with `{ project: path, mode }`, updating `prCiWait` (deleting key on `'auto'`), showing `'Saved'` or error in `#pr-ci-wait-status`, and resetting `lastSettingsRev = null` on failure.
   - Bind click handlers on `#pr-ci-wait-modes` buttons and call `renderPrCiWait(catalog)` from `refreshView()`.

### S6. Lead protocol and user guide (`protocol/app/lead.md`, `docs/guide/pull-requests.md`, `docs/guide/projects-and-tools.md`, `docs/guide/README.md`, shifted `Source:` refs)

1. **`protocol/app/lead.md`**:
   - In **Making the pull request mergeable**:
     - Before running `pr-wait.py`, read `pr_ci_wait` from `wc.js session list` (if absent on an older hub, omit the new flags so `pr-wait.py` keeps its default 5-minute wait).
     - Multi-repo command: `python3 <root>/viewer/app/pr-wait.py --no-checks-wait <mode> --repo-dir <workspace-root> [--ci-seen-repos <a,b>] <window-start-unix-seconds> <pr-url-1>@<pushed-commit-1>@<alias-1> ...` (include `--ci-seen-repos` when `pr_ci_wait.ci_seen_repos` is non-empty).
     - Single-repo command (step 2): `python3 <root>/viewer/app/pr-wait.py --no-checks-wait <mode> --repo-dir <worktree-root> [--ci-seen] <pr-url> <pushed-commit> <window-start-unix-seconds>` (include `--ci-seen` when `pr_ci_wait.ci_seen` is true).
     - Update the readiness rules (`lead.md:774,782`) so `CLEAN`, `HAS_HOOKS`, and `BLOCKED` are all described as ready only with no failed or pending checks (while already-`MERGED` PRs remain handled by step 4).
     - Update the description of the 5-minute no-checks wait: in `auto`, a repo waits 5 minutes from window start only when it has `.github/workflows` files or CI was previously seen on it; `wait` always waits 5 minutes; `no-wait` skips the 5-minute wait.
2. **`docs/guide/`**:
   - `docs/guide/pull-requests.md`: update "How many pull requests does a thread make?" to explain the per-project no-checks wait (`Auto` checks for `.github/workflows` files or previously seen CI, and projects can override it to `Wait 5 min` or `No wait` on the Projects page).
   - `docs/guide/projects-and-tools.md`: update "What can I see on the Projects page?" to mention **PR checks wait** (`Auto`, `Wait 5 min`, `No wait`) under the Settings tab.
   - Check `docs/guide/README.md` (update if any question heading is added or renamed).
   - Refresh every `Source:` line reference across `docs/guide/` (including `docs/guide/pull-requests.md`, `docs/guide/projects-and-tools.md`, `docs/guide/threads.md`, `docs/guide/handoffs.md`) whose target lines shifted due to edits in any modified source file (`protocol/app/lead.md`, `viewer/app/settings.js`, `viewer/app/pr-gate.js`, `viewer/app/hub.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`, `viewer/app/routes.js`, `viewer/pages/projects.js`).

### S7. Tests

1. **Create `viewer/test/app-pr-ci-wait.test.js`**:
   - Unit tests for `settings.normalize`, `projectPrCiWaitFor`, `projectCiSeenFor`, `recordProjectCiSeen` (normalization, `multi:` filtering, prototype-pollution safety, no-op without revision bump when already recorded).
   - Route tests for `PUT /settings/project-pr-ci-wait` (valid modes, `'auto'` deletes override, trailing-slash normalization, `multi:<id>` keys, `400` on invalid mode or empty project) and `GET /settings` returning `project_pr_ci_wait` and `project_ci_seen`.
   - `POST /machine/session` (`list`) and `wc.js session list` compact output returning `pr_ci_wait` for single-repo (`{ mode, ci_seen }`) and multi-repo (`{ mode, ci_seen_repos }`).
   - Auto-learn tests verifying `project_ci_seen` is recorded on non-empty `statusCheckRollup` during `hub.acceptCard` (refused `done` when PR identity matches, single-repo and multi-repo; NOT recorded when a single-repo refused PR fails branch/base/head identity checks) and `threads.js` (`pollMerged` even when `auto_merge` is off, and partial multi-repo failure still recording checks from successful sibling responses).
2. **Create `viewer/test/app-pr-ci-wait.spec.js`** (Playwright):
   - Verifies `#pr-ci-wait-modes` renders `Auto`, `Wait 5 min`, `No wait`, saves via `PUT /settings/project-pr-ci-wait`, persists across reload, displays `#pr-ci-wait-seen` when `project_ci_seen` is set (single-repo and multi-repo), displays `#pr-ci-wait-shared` for shared paths across machines, and does not get clobbered by background settings polls while a write is in flight.
3. **Update `viewer/test/pr-wait.test.js`**:
   - Test `--no-checks-wait` (`auto`, `wait`, `no-wait`, omitted default = `wait`, invalid value exits non-zero).
   - Test `--repo-dir` with `.github/workflows/ci.yml` / `.yaml` vs empty/missing/non-yaml/hidden files.
   - Test `--ci-seen` (single-repo) and `--ci-seen-repos` + `<url>@<commit>@<alias>` (multi-repo with mixed CI / no-CI repos, and missing alias fallback to `wait`).
   - Test `CLEAN` / `HAS_HOOKS` with a pending check does not stop as `ready`, while already-`MERGED` still stops as merged/ready.
4. **Update `viewer/test/app-done-gate.test.js`**:
   - Keep existing `judgePr` exact-object assertions passing, verify `MERGED` remains `{ ok: true }` even with failing/pending checks, and add cases asserting `OPEN` `CLEAN` and `HAS_HOOKS` with failing or pending checks in `statusCheckRollup` are refused (`checks not passed yet: ...`).

### Non-goals

- Changing the 30-minute overall readiness window or 60-second poll interval.
- Changing auto-merge's 2-minute check window (note: tightening `judgePr` in S2.1 intentionally prevents auto-merge from merging a `CLEAN`/`HAS_HOOKS` PR while checks are failing or pending).
- Adding a per-thread override on the New thread page (override lives on the Projects page).
- Adding a separate "reset CI seen" button (`No wait` overrides learned CI directly).

### Edge cases

- **Prototype pollution**: `project_pr_ci_wait` and `project_ci_seen` keys are written via `Object.defineProperty` and read via `Object.hasOwn`.
- **Trailing slashes / path normalization**: all project and repo keys pass through `normalizeProjectPath`, preserving `multi:<id>` keys intact.
- **No-op writes**: `recordProjectCiSeen` skips `settings.update` when all observed repo paths are already recorded, avoiding unnecessary disk writes and `settings_revision` bumps.
- **Unreadable or empty `.github/workflows/`**: treated as no workflow files (never crashes `pr-wait.py`). Non-`.yml`/`.yaml` files, hidden files, and subdirectories inside `.github/workflows/` do not trigger the wait.
- **Older hub**: if `wc.js session list` omits `pr_ci_wait`, omitting `--no-checks-wait` keeps `pr-wait.py`'s default `wait` behavior.
- **External CI on PR #1 (best-effort timing)**: on a repo with no `.github/workflows/` and external CI, `pr-wait.py` in `auto` mode exits once GitHub reports `CLEAN`/`HAS_HOOKS`/`BLOCKED` with empty checks. If external CI registers before `hub.js` runs `checkPr`, the hub records `project_ci_seen` (when the PR matches the thread's branch, base, and head) and refuses `done` if checks are running or failed so the lead returns to polling. If external CI registers only after `done` is accepted, PR #1 already finished, and `pollMerged` records `project_ci_seen` on its next 60-second poll as long as the thread is still in the polling set (unarchived or package thread, not yet marked merged). If the thread is archived or already marked merged before external checks appear, PR #1 will not teach `Auto` and the user can set the project to `Wait 5 min` on the Projects page.

### Validation commands

- S1, S3 & S7: `node --test viewer/test/app-pr-ci-wait.test.js viewer/test/app-verification-options.test.js`
- S2 & S7: `node --test viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/multi-repo-projects.test.js`
- S4 & S7: `node --test viewer/test/pr-wait.test.js`
- S5 & S7: `npm --prefix viewer run test:browser -- test/app-pr-ci-wait.spec.js test/app-verification-options.spec.js`
- S6: `node --test viewer/test/protocol-rules.test.js`
- Additive guard (`viewer/app/**`, `viewer/pages/**`): `node --test machine/test/name-guard.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | blocking | `pr-gate.js:25` accepts `CLEAN`/`HAS_HOOKS` even when `statusCheckRollup` has failing or running checks, contradicting IDEA.md's constraint | upheld | Updated S2.1, S4.3, and D8 so both `pr-gate.js` and `pr-wait.py` require zero failed/pending checks on `CLEAN` and `HAS_HOOKS` |
| mechanics | major | External CI on PR #1 may register after `done` is accepted when `auto_merge` is off; `pollMerged` (`threads.js:640`) only requests `state` | upheld | Updated S2.4 so `pollMerged` requests `state,statusCheckRollup` and records `project_ci_seen`; clarified Edge Cases |
| mechanics | major | S6 omits `--repo-dir`, leaving workflow detection dependent on CWD (breaks if run from a member checkout) | upheld | Updated S6.1 to pass `--repo-dir <worktree-root>` (single-repo) and `--repo-dir <workspace-root>` (multi-repo) |
| mechanics | minor | Awaiting `recordProjectCiSeen` before `withThread` in multi-repo `acceptCard` can consume the 20s deadline | upheld | Updated S2.2 to record `project_ci_seen` after `withThread` on accepted `done` cards (and before throw on refusal) |
| mechanics | minor | Validation invokes two new test files without specifying them; adding `has_checks` to `judgePr` breaks `app-done-gate.test.js:30` | upheld | Kept `judgePr` return shape unchanged (`has_checks` returned by `checkPr` only) and added S7 specifying all new and updated tests |
| mechanics | minor | S6 omits `docs/guide/README.md` check and refreshing shifted `Source:` refs across `docs/guide/` | upheld | Updated S6.2 to check `docs/guide/README.md` and refresh all shifted `Source:` refs |
| intent | minor | Edge-case text for external CI on PR #1 overstates guarantee vs timing | upheld | Clarified Edge Cases ("best-effort timing") alongside S2.4 `pollMerged` learning |
| intent | minor | Decision Log #2 ("`pr-gate.js` / `auto-merge.js` rules unchanged") conflicts with S2 edits | upheld | Appended D8 superseding D2/D7 to match S2 & S4 |
| intent | minor | S6 omits explicit `--repo-dir` in lead commands | upheld | Resolved with mechanics M3 in S6.1 |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Appended Decision Log D8 clarifying `pr-gate.js`, `pr-wait.py`, and `threads.js` changes.
- S2.1 & S4.3: required zero failed/pending checks in `statusCheckRollup` even for `CLEAN` and `HAS_HOOKS` in both `pr-gate.js` and `pr-wait.py`; kept `judgePr` return shape `{ ok, reason }` and put `has_checks` on `checkPr`.
- S2.2: moved `recordProjectCiSeen` on accepted `done` cards after `hub.withThread(...)` so it cannot eat into the 20-second multi-repo deadline.
- S2.4: added `statusCheckRollup` observation to `threads.js` `pollMerged` so external CI is learned even when `auto_merge` is off.
- S6.1: added explicit `--repo-dir <worktree-root>` / `--repo-dir <workspace-root>` to lead `pr-wait.py` commands.
- S6.2: added `docs/guide/README.md` check and refreshing all shifted `Source:` references across `docs/guide/`.
- S7: added explicit test specifications for new and updated test files.
- Edge cases: clarified external CI PR #1 learning as best-effort timing.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | blocking | S2.1 and S4.3 do not state whether already-`MERGED` PRs remain exempt from IDEA.md's failing/pending checks constraint | downgraded (minor) | `pr-gate.js:14`, `pr-wait.py:54,88`, and `lead.md:805` already exempt `MERGED` before check inspection, and S2.1/S4.3 only edited `OPEN` `CLEAN`/`HAS_HOOKS`. Explicitly stated in S2.1, S4.3, S7, and D9 that `MERGED` remains exempt. |
| mechanics | major | On single-repo refused `done` cards, `checkPr` could report `has_checks: true` for a PR URL from another repo whose branch/base/head failed `judgePr` (`pr-gate.js:11-13`, `hub.js:271`) | downgraded (minor) | Leads open PRs from their own worktree (`wc.js git pr`), so a wrong-repo URL is not normal use, and `No wait` overrides if ever hit. Fixed in S2.1: `checkPr` sets `has_checks: true` only when `view` passes the branch/base/head identity checks at `pr-gate.js:11-13`. |
| mechanics | minor | Awaiting `recordProjectCiSeen` after `withThread` in S2.2 still delays the `done` response on a slow settings write | upheld | Cut accepted-path `recordProjectCiSeen` from S2.2 (per intent I1); `pollMerged` (S2.3) observes all accepted `done` PRs off the request path. |
| mechanics | minor | `pollMerged` (`threads.js:640`) uses `Promise.all`, discarding sibling CI observations if one member's GitHub lookup fails | upheld | Updated S2.3 and S7 to use `Promise.allSettled` so successful sibling responses record CI even if another member fails, while keeping merge updates gated on all succeeding. |
| mechanics | minor | External-CI edge case does not note that archived or already-merged threads leave `pollMerged`'s polling set (`threads.js:629,652`) | upheld | Updated Edge Cases to state that limit and point to the `Wait 5 min` override. |
| mechanics | minor | S6.1 leaves `protocol/app/lead.md:774,782` unconditionally saying `CLEAN` and `HAS_HOOKS` are ready | upheld | Updated S6.1 to align `lead.md:774,782` with S2.1 and S4.3. |
| mechanics | minor | S6.2's list of edited source files omits `viewer/app/threads.js`, whose edit shifts `docs/guide/handoffs.md:27` | upheld | Updated S6.2 to list every modified source file including `viewer/app/threads.js` (and `docs/guide/handoffs.md`). |
| mechanics | minor | Validation commands omit `node --test machine/test/name-guard.test.js` mapped to `viewer/app/**` and `viewer/pages/**` (`test-map.json:144,151`) | upheld | Added `node --test machine/test/name-guard.test.js` to Validation commands. |
| intent | minor | Recording `project_ci_seen` in `auto-merge.js` and accepted `hub.js` is redundant with `pollMerged` (`threads.js:628-640`), which polls every accepted unmerged `done` PR every 60s regardless of `auto_merge` | upheld | Cut S2.3 (`auto-merge.js`) and accepted-path recording in S2.2 (`hub.js`); kept `pollMerged` (S2.3) and refused-`done` recording (S2.2); logged D9. |
| intent | minor | Tightening `judgePr` in S2.1 also makes `auto-merge.js` refuse (`not-ready`) a `CLEAN`/`HAS_HOOKS` PR with failing/pending non-required checks, which Non-goals and D8 did not state | upheld | Updated S2.1, Non-goals, and D9 to note this intentional consequence of tightening `judgePr`. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Settings storage, HTTP route, API docs, and session delivery (S1, S3, S7.1 partial) | `viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/sessions.js`, `viewer/app/wc.js`, `viewer/app/API.md`, `viewer/test/app-pr-ci-wait.test.js` | standard / gpt-6.1-terra | `wc-9c60441d1fda-worker` | `node --test viewer/test/app-pr-ci-wait.test.js viewer/test/app-verification-options.test.js` & `name-guard.test.js` | done |
| T2 | Foreground PR poller no-checks wait, workflow check, and check enforcement (S4, S7.3) | `viewer/app/pr-wait.py`, `viewer/test/pr-wait.test.js` | standard / gpt-6.1-terra | `wc-9c60441d1fda-worker-2` | `node --test viewer/test/pr-wait.test.js` & `name-guard.test.js` | done |
| T3 | Done gate check enforcement and auto-learn CI observation (S2, S7.1 auto-learn, S7.4) | `viewer/app/pr-gate.js`, `viewer/app/hub.js`, `viewer/app/threads.js`, `viewer/test/app-done-gate.test.js`, `viewer/test/app-pr-ci-wait.test.js` | standard / gpt-6.1-terra | `wc-9c60441d1fda-worker-3` | `node --test viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/multi-repo-projects.test.js viewer/test/app-pr-ci-wait.test.js` | done |
| T4 | Projects page PR checks wait UI and Playwright test (S5, S7.2) | `viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/test/app-pr-ci-wait.spec.js`, `viewer/test/app-verification-options.spec.js` | standard / gpt-6.1-terra | `wc-9c60441d1fda-worker-4` | `npm --prefix viewer run test:browser -- test/app-pr-ci-wait.spec.js test/app-verification-options.spec.js` | done |
| T5 | Lead protocol, user guide updates, and script-driven `Source:` ref remap (S6) | `protocol/app/lead.md`, `docs/guide/` | standard / gpt-6.1-terra | `wc-9c60441d1fda-worker-5` | `node --test viewer/test/protocol-rules.test.js` | done |

## Log

- 2026-12-01: IDEA.md confirmed (`mode: thorough`). Overlap check via `session leads` found no active overlapping threads.
- 2026-12-01: Q1 and Q2 settled by user. Second overlap check via `session leads` before `ready-for-review` found only one unrelated active thread (`99ec4e17ba87`).
- 2026-12-01: Round 1 review completed (9 findings: 1 blocking, 2 major, 6 minor; all 9 upheld and fixed). Starting Round 2.
- 2026-12-01: Round 2 review completed (10 findings: 0 upheld blocking/major; 2 downgraded to minor and fixed, 8 minor upheld and fixed). Round 2 clean; Mermaid diagram added; status set to `approved`.
- 2026-12-01 — T2 accepted (band: scout): PR poller no-checks wait, workflow check, and check enforcement merged.
- 2026-12-01 — Choice: T1, `viewer/app/settings.js`: Treat null-prototype dictionaries as plain objects alongside ordinary object literals.
- 2026-12-01 — T1 accepted (band: scout): settings storage, HTTP route, API docs, and session delivery merged.
- 2026-12-01 — T3 accepted (band: scout): done gate check enforcement and auto-learn CI observation merged.
- 2026-12-01 — Choice: T4, `viewer/pages/projects.js`: display multi-repo aliases in their saved member order.
- 2026-12-01 — Choice: T4, `viewer/test/app-pr-ci-wait.spec.js`: add an optional screenshot environment variable to capture the visible settings page.
- 2026-12-01 — T4 accepted (band: scout): Projects page PR checks wait UI and Playwright test merged (expanded boundary to scope existing verification locators in `app-verification-options.spec.js`).
- 2026-12-01 — T5 accepted (band: scout): lead protocol, user guide updates, and script-driven `Source:` ref remap merged.
