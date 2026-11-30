---
slug: auto-update
status: ready-for-review
created: 2026-11-30
---

# Auto-update setting

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Periodic checks and automatic installation when idle: when Auto-update is enabled, wheelchair checks on a periodic schedule and automatically installs available updates when idle; when disabled, updates are manual via the "Update now" button. | Gives the Auto-update toggle a clear purpose, keeps wheelchair up to date automatically, and preserves manual control via "Update now". | user |
| 2 | Idle means no agent is actively working a turn (idle/waiting open threads do not block auto-updates). Pressing "Update now" while an agent is mid-turn warns Collin and asks for confirmation before restarting. | Avoids cutting off work in progress while preventing idle open threads from blocking automatic updates indefinitely. | user |
| 3 | Detached self-update runner executes `install.sh` non-interactively: systemd `KillMode=process` (`install.sh:472`) and launchd `AbandonProcessGroup=true` (`install.sh:400`) keep detached child processes alive across service restarts, and `has_terminal()` (`install.sh:236-242`) skips interactive prompts when stdin/stdout are non-TTY. | Verified in source; settles Watch List #1 without modifying `install.sh` prompt logic. | defaulted |
| 4 | Hub machine only: updates target only the hub machine (web clients/phones reload the updated app after the hub restarts); no multi-machine rollout. | Collin has no plans to run extra worker machines soon; keeping updates hub-only avoids unnecessary multi-machine complexity. | user |
| 5 | No automatic downgrade when switching from `main` to `release`: if the current commit is ahead of (or not an ancestor of) the latest release, stay on the current commit and wait until a newer release is published. | Avoids unexpected downgrades that could drop features or hit incompatible saved state. | user |
| 6 | Clean-tree and unpushed-commit safety guard before checkout: refuse updates if the canonical clone has tracked uncommitted changes, an in-progress merge/rebase, or unpushed local commits that would be orphaned; check out `main` cleanly for the `main` channel and detached release tag for the `release` channel. | Settles Watch List #2 and protects local work in the canonical clone. | defaulted |
| 7 | Overlap with d1205f545b2a: Keep the auto-update Settings and machine service changes in this plan; d1205f545b2a is adding separate session compaction settings in the same files and is not doing auto-update work (overlap card bb173906-46ad-4ae3-97a6-345e8d4cae1b) | Both threads add independent settings and endpoints rather than changing shared Settings infrastructure. | user |
| 8 | Agreed mockups: use the refreshed hub-only mockups `docs/plans/auto-update/artifacts/mockup-updates-mobile.html` (390×844) and `docs/plans/auto-update/artifacts/mockup-updates-desktop.html` (1280×800). | Both screens match the hub-only design, cover update-available, error, and busy-turn states, and fit the existing Settings page layout. | user |

## Spec

### Mockups

| Path | Screen / State | Size |
|---|---|---|
| `docs/plans/auto-update/artifacts/mockup-updates-mobile.html` | Settings → Updates (hub-only, update available) | 390×844 |
| `docs/plans/auto-update/artifacts/mockup-updates-desktop.html` | Settings → Updates (hub-only, actionable local-changes error & mid-turn confirmation) | 1280×800 |

### 1. Settings Persistence & Validation (`viewer/app/settings.js`, `viewer/app/routes.js`)

- Add `auto_update` to `defaults()` and `normalize()` in `viewer/app/settings.js`:
  - Shape: `{ enabled: false, channel: 'release' }`.
  - `enabled`: boolean, default `false`. Non-boolean saved values normalize to `false`.
  - `channel`: `'main' | 'release'`, default `'release'`. Any other saved value normalizes to `'release'`.
- Include `auto_update` in `settings.describe(hub)` (so `GET /wheelchair/api/settings` returns it).
- Accept `auto_update` in `PUT /wheelchair/api/settings/preferences` (`viewer/app/routes.js`):
  - Must be a plain object with only `enabled` and/or `channel` keys (reject unknown keys, non-boolean `enabled`, or channel outside `['main', 'release']` with HTTP 400).
  - Merges provided fields into `value.auto_update` inside `settings.update(hub, ...)` (which bumps the `settings` revision).
  - When `channel` changes, clear any cached check target from the previous channel in `auto-update` state (or mark `stale_channel: true` so Settings does not display an old channel's target) and bump the `updates` revision.

### 2. Hub Update Controller, Routes & Scheduler (`viewer/app/auto-update.js`, `viewer/app/hub.js`, `viewer/app/routes.js`)

Create `viewer/app/auto-update.js` to own hub-side update state, idle detection, and machine delegation.

#### Revision domain
- Add `updates: 0` to `hub.settingsRevs` in `viewer/app/hub.js`. Bump `hub.bumpSettingsRevision('updates')` whenever an update check, run, or persisted status transition occurs.

#### Active-turn (idle) detection
- Export `activeTurns(hub)`: reads `await hub.allThreads()`, ignores `thread.archived`, and collects every session `s` in `thread.sessions || []` where `s.live === true` and any of:
  - `!s.ready` or `s.status === 'starting'`
  - `s.turn_ended === false`
  - `Array.isArray(s.steps) && s.steps.some((step) => !step.ended_at)`
- Returns `{ busy: list.length > 0, count: list.length, threads: uniqueThreadSummaries }` where each summary has `{ id, title }`.
- Idle open threads whose live sessions are `ready: true`, `turn_ended: true`, and have no open steps do **not** count as busy.

#### Hub HTTP endpoints (`viewer/app/routes.js`, under `/wheelchair/api/settings/updates`)
1. `GET /wheelchair/api/settings/updates`:
   - Loads `auto_update` preference from `settings.load(hub)`.
   - Queries the local `hub` machine (`GET /v1/update/status`) via `hub.client` (handling machine-unreachable gracefully by returning `{ state: 'error', error: 'Hub machine service is unreachable', ... }`).
   - Computes `activeTurns(hub)` and returns:
     ```json
     {
       "enabled": true,
       "channel": "release",
       "current_sha": "<40-char hub.codeVersion>",
       "current_label": "v0.3.0",
       "state": "idle | checking | up_to_date | update_available | ahead_of_release | updating | succeeded | error",
       "update_available": false,
       "ahead_of_release": false,
       "target_sha": null,
       "target_label": null,
       "last_checked_at": "ISO-8601 | null",
       "updated_at": "ISO-8601 | null",
       "pending_auto_update": false,
       "deferred_reason": null,
       "error": null,
       "busy": { "busy": false, "count": 0, "threads": [] },
       "updates_revision": "<bootId>:<seq>"
     }
     ```
   - If persisted `state === 'succeeded'` and `to_sha === hub.codeVersion`, present `state: 'up_to_date'` (or keep `updated_at` visible) once a newer check runs, or show `"Updated to <target_label>"` when `updated_at` is recent and no newer update is available.
2. `POST /wheelchair/api/settings/updates/check`:
   - Calls `POST /v1/update/check` on the `hub` machine with `{ channel }`.
   - If the machine reports `409` (update already in progress), relays `409` with the message.
   - Bumps `updates` revision and returns `200` with the refreshed status payload.
3. `POST /wheelchair/api/settings/updates/run`:
   - Accepts optional `{ force: boolean }` (default `false`; reject non-boolean with 400).
   - Checks `activeTurns(hub)`. If `busy` and `!force`, returns `409` with `{ error: 'active_turns', message: 'An agent is currently mid-turn. Confirm to update anyway.', count, threads }`.
   - Calls `POST /v1/update/apply` on the `hub` machine with `{ channel }`.
   - If the machine reports already up to date or ahead of release (`status: 'up_to_date' | 'ahead_of_release'`), bumps `updates` revision and returns `200` with the status payload (no restart).
   - If the machine refuses due to dirty tree, unpushed commits, worktree checkout, or an update already in progress (`409`), bumps `updates` revision and relays `409` with `{ error, message }`.
   - When the detached runner starts, bumps `updates` revision and returns `202` with the updating status payload.

#### Periodic scheduler (`viewer/app/hub.js`, `viewer/app/auto-update.js`)
- In `Hub` constructor, accept `updateCheckInterval` (default `Number(process.env.WHEELCHAIR_UPDATE_CHECK_MS ?? 3_600_000)`, i.e. 60 minutes).
- In `Hub.init()`, start `this.updateTimer = setInterval(() => { if (this.closed) return; launch('updatePromise', () => autoUpdate.periodicTick(this)); }, this.updateCheckInterval)` and call `.unref()`. Clear `this.updateTimer` and await `this.updatePromise` in `Hub.close()`.
- `periodicTick(hub)`:
  - Loads `settings.load(hub)`. If `!settings.auto_update.enabled`, clears `pending_auto_update` and returns.
  - Runs `POST /v1/update/check` on the `hub` machine for `settings.auto_update.channel`.
  - If `update_available` is true:
    - Checks `activeTurns(hub)`.
    - If idle, clears `pending_auto_update` and invokes `POST /v1/update/apply`.
    - If busy, sets `pending_auto_update = true` and `deferred_reason = 'Waiting for active turns to finish'`, bumps `updates` revision, and does not apply yet.
- **Idle follow-through**: Inside `Hub.init()`'s existing 60-second `waitTimer` (or a dedicated lightweight helper called on `waitTimer`), call `autoUpdate.flushPending(hub)`. If `pending_auto_update` is true, `settings.auto_update.enabled` is still true, and `activeTurns(hub)` is now idle, re-check and invoke `POST /v1/update/apply`.

### 3. Machine Service Update Endpoints & Detached Runner (`machine/service.js`, `machine/update-runner.js`, `machine/API.md`)

All `/v1/update/*` routes in `machine/service.js` require hub authentication (`await this.authorize(request, 'hub')`).

#### Persisted state & lock file
- Stored at `path.join(this.stateDir, 'auto-update-state.json')` using atomic write (write temp + rename).
- Runner log file at `path.join(this.stateDir, 'auto-update.log')`.
- **Stale lock recovery**: When reading state in `GET /v1/update/status`, `POST /v1/update/check`, or `POST /v1/update/apply`, if `state === 'updating'` and `pid` is present:
  - Test liveness with `process.kill(pid, 0)` (treating `ESRCH` as dead, `EPERM` as alive).
  - If the runner PID is dead and `current_sha === target_sha` (meaning `install.sh` restarted services right as the runner finished or exited), mark `state: 'succeeded'`, `to_sha: current_sha`.
  - If the runner PID is dead and `current_sha !== target_sha`, mark `state: 'error'`, `error: 'Previous update stopped unexpectedly before finishing. Check auto-update.log and try again.'` and persist.

#### Canonical clone guard
- Before `check` or `apply`, verify `this.root` is a canonical clone (matching `install/guard.sh`):
  - `fs.lstatSync(path.join(this.root, '.git')).isDirectory()` is true (not a linked worktree `.git` file), and `this.root` is not under `~/.local/state/wheelchair/worktrees`.
  - On violation, return `409` with a plain-language message: `"Auto-update only runs from the canonical wheelchair checkout, not a worktree."`

#### `POST /v1/update/check` `{ channel: 'main' | 'release' }`
- Validate `channel` is `'main'` or `'release'` (400 otherwise).
- If an update is actively running (`state === 'updating'` and runner PID alive), return `409` (`An update is already in progress`).
- Run `git -C <this.root> fetch origin main --tags --prune-tags` (timeout 30s). On network/git failure, persist `state: 'error'`, `error: <plain message>`, `last_checked_at`, and return `200` with the error state (so Settings displays the failure cleanly).
- Read `current_sha = git -C <this.root> rev-parse HEAD` and `current_label`:
  - First `v*` tag pointing at `HEAD` (`git tag --points-at HEAD 'v*'`), else `main@${current_sha.slice(0, 7)}` if on `main`, else `current_sha.slice(0, 7)`.
- Resolve target:
  - **`channel === 'main'`**:
    - `target_sha = git -C <this.root> rev-parse origin/main`
    - `target_label`: exact `v*` tag at `target_sha` if any, else `main@${target_sha.slice(0, 7)}`.
    - `update_available = (target_sha !== current_sha)`.
    - `state = update_available ? 'update_available' : 'up_to_date'`.
  - **`channel === 'release'`**:
    - Resolve latest published non-draft, non-prerelease release tag:
      1. Try `gh release list --limit 20 --json tagName,isDraft,isPrerelease` in `this.root` (timeout 15s); pick the first entry with `!isDraft && !isPrerelease` whose tag exists locally after fetch.
      2. If `gh` is unavailable or fails, fall back to `git -C <this.root> tag -l 'v*'` filtered to stable semver tags `^v\d+\.\d+\.\d+$` (no `-prerelease` suffix), sorted by numeric `(major, minor, patch)` descending, taking the highest.
    - If no release tag is found: `update_available = false`, `ahead_of_release = false`, `state = 'up_to_date'`, `target_sha = null`, `target_label = null`.
    - Otherwise resolve `target_sha = git -C <this.root> rev-list -n 1 <tag>` and `target_label = <tag>`.
    - If `target_sha === current_sha`: `update_available = false`, `ahead_of_release = false`, `state = 'up_to_date'`.
    - Else check `git -C <this.root> merge-base --is-ancestor <target_sha> <current_sha>`:
      - Exit 0 (`HEAD` is ahead of the latest release): `update_available = false`, `ahead_of_release = true`, `state = 'ahead_of_release'` (no downgrade).
      - Non-zero: `update_available = true`, `ahead_of_release = false`, `state = 'update_available'`.
- Persist updated check fields (`channel`, `current_sha`, `current_label`, `target_sha`, `target_label`, `update_available`, `ahead_of_release`, `state`, `last_checked_at`, `error: null`) to `auto-update-state.json` and return `200`.

#### `POST /v1/update/apply` `{ channel: 'main' | 'release' }`
- Runs the same canonical-clone guard, single-flight lock check, and fresh version resolution as `check`.
- If `!update_available` (`up_to_date` or `ahead_of_release`), return `200` with the current status (do not checkout or restart).
- **Safety checks before checkout**:
  1. Uncommitted tracked changes: `git -C <this.root> status --porcelain --untracked-files=no` must be empty, and none of `.git/MERGE_HEAD`, `.git/REBASE_HEAD`, `.git/CHERRY_PICK_HEAD`, `.git/rebase-merge`, `.git/rebase-apply` may exist. If violated, persist `state: 'error'` and return `409` with `{ error: 'dirty_tree', message: 'Local uncommitted changes in the wheelchair folder would be overwritten. Commit or stash them before updating.' }`.
  2. Unpushed local commits: check whether `HEAD` is reachable from `origin/main` (`git merge-base --is-ancestor HEAD origin/main`) OR reachable from any remote-tracking ref (`git branch -r --contains HEAD` non-empty) OR tagged (`git tag --points-at HEAD` non-empty). If none hold, persist `state: 'error'` and return `409` with `{ error: 'unpushed_commits', message: 'There are local commits in the wheelchair folder that are not on origin. Push or remove them before updating.' }`.
- Spawn `node <this.root>/machine/update-runner.js` detached (`detached: true`, `stdio: ['ignore', logFd, logFd]`, `env: process.env`) with CLI args `--root <this.root> --state-file <stateFile> --channel <channel> --target-sha <target_sha> --target-label <target_label> --from-sha <current_sha>` (plus `--target-tag <tag>` when `channel === 'release'`), and call `child.unref()`.
- Persist `{ state: 'updating', pid: child.pid, started_at, channel, from_sha: current_sha, target_sha, target_label, error: null }` to `auto-update-state.json` and return `202`.

#### Detached Runner (`machine/update-runner.js`)
- Runs independently of `wheelchair-machine` and `wheelchair-viewer` so it survives `systemctl --user restart wheelchair-viewer.service wheelchair-machine.service` (`KillMode=process`) and macOS `launchctl bootout/bootstrap` (`AbandonProcessGroup=true`).
- Steps:
  1. Re-run the clean-tree and unpushed-commit safety checks; abort and write `state: 'error'` on violation.
  2. Checkout target:
     - `channel === 'main'`: `git -C <root> checkout -B main <target_sha>`
     - `channel === 'release'`: `git -C <root> checkout --detach <target_tag>`
  3. Run `bash <root>/install.sh` (configurable via `WHEELCHAIR_UPDATE_INSTALL_CMD` for tests) with `stdin: 'ignore'` (non-TTY so `has_terminal()` is false and no interactive prompts run).
  4. On non-zero exit from git or `install.sh`: atomically write `{ state: 'error', error: <plain summary>, failed_at, channel, from_sha, target_sha, target_label }` to `--state-file` and exit non-zero.
  5. On exit 0: atomically write `{ state: 'succeeded', updated_at, last_checked_at: updated_at, channel, from_sha, to_sha: target_sha, target_label, current_sha: target_sha, current_label: target_label, update_available: false, ahead_of_release: false, error: null }` to `--state-file` and exit 0.

### 4. Settings Page UI (`viewer/pages/settings.js`, `viewer/pages/settings.css`)

- Add a 9th category to `CATEGORIES` in `viewer/pages/settings.js`:
  `{ key: 'updates', title: 'Updates', line: 'Auto-update, release channel and manual updates', lede: 'Keep wheelchair up to date on the hub machine.', note: true, blocks: ['updates'] }`
- Wire the `updates` revision domain into `pollRevision` so changes to `updates` revision refresh the `updates` block automatically.
- Render the `updates` block following the agreed mockups (`mockup-updates-mobile.html` and `mockup-updates-desktop.html`):
  - **Update settings** box:
    - **Auto-update** switch (`role="switch"`, `aria-checked`) calling `PUT /wheelchair/api/settings/preferences` with `{ auto_update: { enabled } }`.
    - **Update channel** segmented radiogroup (`Main (latest changes)` / `Releases only`) calling `PUT /wheelchair/api/settings/preferences` with `{ auto_update: { channel } }`.
  - **Update status** box:
    - Status indicator dot + headline (e.g. `Up to date · v0.3.0`, `Update available: v0.4.0`, `Ahead of latest release (v0.3.0)`, `Updating to v0.4.0…`, `Restarting wheelchair…`, `Update failed`) and subtitle (`Current version: … · Last checked …`, plus `Waiting for active turns to finish` when `pending_auto_update` is true).
    - Inline error alert box when `state === 'error'` showing the plain-language reason.
    - Inline mid-turn warning banner when **Update now** returns `409 active_turns`, showing how many agents are mid-turn with **Update anyway** (`POST /wheelchair/api/settings/updates/run` with `{ force: true }`) and **Cancel** buttons.
    - Actions row: primary **Update now** button and secondary **Check now** button (disabled while checking or updating).
  - **Restart reconnect handling**: while `state === 'updating'`, poll `GET /wheelchair/api/settings/updates` every 3 seconds. If fetch fails with a network error (hub restarting), show `"Restarting wheelchair…"` without treating it as an error; once the hub answers again with a new boot id or `state !== 'updating'`, reload the page (when the boot id / version changed) or repaint the final status.

### 5. Documentation & Routers

- Update `viewer/AGENTS.md` and `viewer/app/API.md` to document `viewer/app/auto-update.js` and the `/wheelchair/api/settings/updates*` endpoints + `auto_update` preference.
- Update `machine/AGENTS.md` and `machine/API.md` to document `machine/update-runner.js` and the `/v1/update/*` endpoints.

### Non-goals

- Multi-machine / worker-node rollout (hub machine only).
- Updating `sudo-helper/` (stays a manual root install).
- Automatic downgrades when switching from `main` to `release`.
- Changing `install.sh`'s interactive serving setup or canonical-clone guard.

### Validation Commands

- `node --test viewer/test/app-settings.test.js`
- `node --test viewer/test/app-auto-update.test.js`
- `node --test machine/test/update.test.js`
- `node --test machine/test/name-guard.test.js`
- `npx --prefix viewer playwright test viewer/test/app-updates.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** pending start.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-11-30: `IDEA.md` confirmed (`mode: thorough`). Checked `session leads`: no overlapping active threads. Checked `gh release list`: real GitHub releases exist (`v0.1.0`, `v0.2.0`, `v0.3.0`).
- 2026-11-30: Q1 answered — check periodically and auto-update when idle.
- 2026-11-30: Designer posted mobile and desktop mockups; posted both artifact cards.
- 2026-11-30: Q2 answered — wait for active turns to finish; Update now warns and confirms if busy. Settled Watch List #1 via scout (`install.sh:236-242,400,472`).
- 2026-11-30: Q3 answered — hub machine only. Messaged designer to remove multi-machine status rows from mockups.
- 2026-11-30: Q4 answered — wait for next newer release (no automatic downgrade). Watch List is now empty.
- 2026-11-30: Overlap with `d1205f545b2a` settled — keep plan as-is (Decision #7).
- 2026-11-30: Collin agreed to refreshed hub-only mockups (Decision #8). Stopped designer. Ran pre-review `session leads` check: no new overlaps. Set `status: ready-for-review` and started Review Round 1.
