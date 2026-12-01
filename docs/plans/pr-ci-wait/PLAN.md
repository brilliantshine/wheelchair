---
slug: pr-ci-wait
status: ready-for-review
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

## Spec

### Overview

Replace the unconditional 5-minute no-checks wait in pull request readiness polling with a per-project setting (`auto`, `wait`, `no-wait`, defaulting to `auto`). In `auto` mode, a repository waits 5 minutes on an empty `statusCheckRollup` if and only if:
1. `<repo-dir>/.github/workflows/` contains at least one `.yml` or `.yaml` file, **or**
2. The hub has previously observed a non-empty `statusCheckRollup` on a PR for that repository (`project_ci_seen`).

Otherwise, when GitHub reports the PR ready (`CLEAN`, `HAS_HOOKS`, or `BLOCKED` with no failed or pending checks) and `statusCheckRollup` is empty, `pr-wait.py` finishes immediately without waiting 300 seconds.

### S1. Settings storage and HTTP API (`viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/app/API.md`)

1. **`viewer/app/settings.js`**:
   - Export `PR_CI_WAIT_MODES = ['auto', 'wait', 'no-wait']`.
   - Export `projectPrCiWaitFor(settings, project)`: normalizes `project` with `normalizeProjectPath(project)`; returns `'wait'` or `'no-wait'` if `settings?.project_pr_ci_wait` has that own property with that value, else `'auto'`.
   - Export `projectCiSeenFor(settings, repoPath)`: normalizes `repoPath` with `normalizeProjectPath(repoPath)`; returns `true` iff `settings?.project_ci_seen?.[normalized] === true`.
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

### S2. Auto-learn CI observation (`viewer/app/pr-gate.js`, `viewer/app/hub.js`, `viewer/app/auto-merge.js`)

1. **`viewer/app/pr-gate.js`**:
   - In `judgePr(view, thread, card)`: include `has_checks: Array.isArray(view.statusCheckRollup) && view.statusCheckRollup.length > 0` on the returned object (both `{ ok: true, has_checks }` and `{ ok: false, reason, has_checks }`).
   - `checkPr(thread, card)` returns `judgePr`'s result (including `has_checks` whenever `view` was parsed).

2. **`viewer/app/hub.js` (`acceptCard` for `done` cards)**:
   - Single-repo: after `const gate = await this.checkPr(thread, checked.card)` completes, if `gate.has_checks`, call `await settings.recordProjectCiSeen(this, [thread.project]).catch(() => {})` regardless of whether `gate.ok` is true or false.
   - Multi-repo: after checking all `checked.card.prs` entries (collecting each `member.path` whose `checkPr` result had `has_checks === true`), if any paths were collected, call `await settings.recordProjectCiSeen(this, seenPaths).catch(() => {})` regardless of whether the overall `done` gate passed or failed.

3. **`viewer/app/auto-merge.js`**:
   - Single-repo `attempt`: after parsing `view` from `gh pr view`, if `Array.isArray(view.statusCheckRollup) && view.statusCheckRollup.length > 0`, call `await settings.recordProjectCiSeen(hub, [thread.project]).catch(() => {})`.
   - Multi-repo `attemptMulti`: after fetching `viewMulti` for all `done.prs` entries, collect `member.path` for every entry whose parsed `view.statusCheckRollup` is non-empty; if non-empty, call `await settings.recordProjectCiSeen(hub, seenPaths).catch(() => {})`.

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
   - Include `pr_ci_wait: response.pr_ci_wait` in the compact JSON object returned by `wc.js session list` (omitting nothing when present; passing `undefined` cleanly if an older hub omits it).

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

3. **Wait decision per repo `needs_empty_wait(mode, repo_dir, ci_seen, has_alias=True)`**:
   - `mode == 'wait'` -> `True`
   - `mode == 'no-wait'` -> `False`
   - `mode == 'auto'`:
     - If `not has_alias` (multi-repo target passed without `@<alias>`) -> `True` (safe fallback).
     - Else -> `bool(ci_seen) or has_workflow_files(repo_dir)`.
   - When `needs_empty_wait` is `False`, a ready PR (`CLEAN`, `HAS_HOOKS`, or `BLOCKED` with no failed/pending checks) with empty `statusCheckRollup` is treated as ready immediately without waiting `time.time() - window_start >= 300`.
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
   - `savedPrCiWait(path)` returns `prCiWait[path]` if present, else `'auto'`.
   - `renderPrCiWait(catalog)`:
     - Updates `#pr-ci-wait-modes` buttons (`disabled = !settings`, `aria-checked`), `#pr-ci-wait-status`, and `#pr-ci-wait-shared` (same shared-path-across-machines message as `#verify-shared`).
     - Updates `#pr-ci-wait-seen`:
       - For a single-repo project: if `ciSeen[path] === true`, show `"CI checks were seen on this repo."` (`hidden = false`), else hide it.
       - For a multi-repo project (`selection.multi` / matching entry in `settings.multi_repo_projects`): find member repos whose normalized `repo.path` has `ciSeen[normalized] === true`; if any, show `"CI checks were seen on: <aliases>."` (`hidden = false`), else hide it.
   - `savePrCiWait(path, mode)`: same per-path serialized queue + ticket pattern as `saveVerification`, calling `PUT ${API}/settings/project-pr-ci-wait` with `{ project: path, mode }`, updating `prCiWait` (deleting key on `'auto'`), showing `'Saved'` or error in `#pr-ci-wait-status`, and resetting `lastSettingsRev = null` on failure.
   - Bind click handlers on `#pr-ci-wait-modes` buttons and call `renderPrCiWait(catalog)` from `refreshView()`.

### S6. Lead protocol and user guide (`protocol/app/lead.md`, `docs/guide/pull-requests.md`, `docs/guide/projects-and-tools.md`)

1. **`protocol/app/lead.md`**:
   - In **Making the pull request mergeable**:
     - Before running `pr-wait.py`, read `pr_ci_wait` from `wc.js session list` (if absent on an older hub, omit the new flags so `pr-wait.py` keeps its default 5-minute wait).
     - Multi-repo command: `python3 <root>/viewer/app/pr-wait.py --no-checks-wait <mode> [--ci-seen-repos <a,b>] <window-start-unix-seconds> <pr-url-1>@<pushed-commit-1>@<alias-1> ...` (include `--ci-seen-repos` when `pr_ci_wait.ci_seen_repos` is non-empty).
     - Single-repo command (step 2): `python3 <root>/viewer/app/pr-wait.py --no-checks-wait <mode> [--ci-seen] <pr-url> <pushed-commit> <window-start-unix-seconds>` (include `--ci-seen` when `pr_ci_wait.ci_seen` is true).
     - Update the description of the 5-minute no-checks wait: in `auto`, a repo waits 5 minutes from window start only when it has `.github/workflows` files or CI was previously seen on it; `wait` always waits 5 minutes; `no-wait` skips the 5-minute wait.
2. **`docs/guide/pull-requests.md`**:
   - Update "How many pull requests does a thread make?" to explain the per-project no-checks wait (`Auto` checks for `.github/workflows` files or previously seen CI, and projects can override it to `Wait 5 min` or `No wait` on the Projects page). Refresh `Source:` line references.
3. **`docs/guide/projects-and-tools.md`**:
   - Update "What can I see on the Projects page?" to mention **PR checks wait** (`Auto`, `Wait 5 min`, `No wait`) under the Settings tab. Refresh `Source:` line references.

### Non-goals

- Changing the 30-minute overall readiness window or 60-second poll interval.
- Changing `pr-gate.js` acceptance criteria or `auto-merge.js`'s 2-minute check window.
- Adding a per-thread override on the New thread page (override lives on the Projects page).
- Adding a separate "reset CI seen" button (`No wait` overrides learned CI directly).

### Edge cases

- **Prototype pollution**: `project_pr_ci_wait` and `project_ci_seen` keys are written via `Object.defineProperty` and read via `Object.hasOwn`.
- **Trailing slashes / path normalization**: all project and repo keys pass through `normalizeProjectPath`, preserving `multi:<id>` keys intact.
- **No-op writes**: `recordProjectCiSeen` skips `settings.update` when all observed repo paths are already recorded, avoiding unnecessary disk writes and `settings_revision` bumps.
- **Unreadable or empty `.github/workflows/`**: treated as no workflow files (never crashes `pr-wait.py`). Non-`.yml`/`.yaml` files, hidden files, and subdirectories inside `.github/workflows/` do not trigger the wait.
- **Older hub**: if `wc.js session list` omits `pr_ci_wait`, omitting `--no-checks-wait` keeps `pr-wait.py`'s default `wait` behavior.
- **External CI on PR #1**: if external CI registers after `pr-wait.py` exits, `hub.js` (`done` gate) or `auto-merge.js` observes the non-empty `statusCheckRollup`, records `project_ci_seen[repoPath] = true`, and if checks are still running/failed `done` is refused so the lead returns to polling.

### Validation commands

- S1 & S3: `node --test viewer/test/app-pr-ci-wait.test.js viewer/test/app-verification-options.test.js`
- S2: `node --test viewer/test/app-done-gate.test.js viewer/test/app-auto-merge.test.js viewer/test/multi-repo-projects.test.js`
- S4: `node --test viewer/test/pr-wait.test.js`
- S5: `npm --prefix viewer run test:browser -- test/app-pr-ci-wait.spec.js test/app-verification-options.spec.js`
- S6: `node --test viewer/test/protocol-rules.test.js`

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
- 2026-12-01: Q1 and Q2 settled by user. Second overlap check via `session leads` before `ready-for-review` found only one unrelated active thread (`99ec4e17ba87`).
