---
slug: auto-update
status: verifying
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
| 9 | Release channel uses GitHub releases (`gh release view`) as its sole source, with no local-tag fallback; release ancestry checks both directions and rejects git errors; `check` and `apply` are split so idle and preference checks run after network fetch right before spawning the runner. | Prevents installing unpublished tags or downgrading/jumping to divergent commits, and eliminates the fetch-window race between idle/settings checks and apply. | review-round-1 |
| 10 | Auto-update apply requires serving mode (`serve: true` + non-empty `origin` in `.serving`) and refuses non-`main` branches; failed installs do not roll back Git; `--service` mode eagerly initializes `Hub` at boot so background update checks run even with zero open tabs. | Prevents `install.sh` from stopping a non-serving viewer without restarting it, avoids reverting files under an already-restarted viewer, and ensures periodic checks actually run on quiet service boots. | review-round-2 |
| 11 | Serving check reads `~/.cache/agent-graphs/.serving` (`serve: true` and non-empty `origin`, matching `install.sh:36-37,248-250`) and surfaces `serving: false` in status so `periodicTick` skips `apply` cleanly; both `main` and `release` channels enforce `atOrBehind` across `hub_sha`, `machine_sha`, and `head_sha`; `machine/update-runner.js` scrubs sign-in tokens before writing `auto-update.log` and records explicit `last_failed_sha`; `activeTurns` also counts deliverable queued `s.queue` messages. | Fixes the real `.serving` path, prevents token leaks in `auto-update.log`, prevents downgrading `head_sha` or `main`, closes the prompt-submission idle gap, and ensures failed installs are always retryable. | review-round-3 |

## Spec

### Overview Flow

```mermaid
flowchart TD
  A["Hourly timer (if Auto-update on) or Update now button"] --> B["Check remote target (main or latest GitHub release)"]
  B --> C{"Update available and not a downgrade?"}
  C -- "no" --> D["Show up to date or ahead of release"]
  C -- "yes" --> E{"Any agent actively mid-turn?"}
  E -- "yes (auto)" --> F["Wait until idle, then re-check"]
  E -- "yes (manual)" --> G["Warn in Settings and ask to confirm"]
  G -- "confirm" --> H["Check serving mode, clean tree, branch and unpushed commits"]
  E -- "no" --> H
  H -- "blocked" --> I["Show plain reason in Settings; change nothing"]
  H -- "safe" --> J["Spawn detached updater to check out target and run installer"]
  J --> K["Installer restarts viewer and machine services"]
  K --> L["Settings reconnects and confirms both services run the new version"]
```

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
  - When `enabled` becomes `false`, immediately clear `pending_auto_update` and `deferred_reason` on the hub and bump `hub.bumpSettingsRevision('updates')`.
  - When `channel` changes, bump `hub.bumpSettingsRevision('updates')`.

### 2. Hub Update Controller, Routes, Boot & Scheduler (`viewer/app/auto-update.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/server.js`)

Create `viewer/app/auto-update.js` to own hub-side update state, idle detection, and machine delegation.

#### Eager Hub init in `--service` mode (`viewer/server.js`)
- Extract `ensureApp()` from `routeRequest` (`viewer/server.js:2199-2212`).
- When `config.service` is true, call `ensureApp().catch((error) => console.error('viewer: hub init failed:', error))` right after the HTTP server starts listening, so `Hub.init()` and its periodic `updateTimer` start immediately on a quiet service boot even before any browser tab or API request arrives.

#### Machine client contract
- All calls from `viewer/app/auto-update.js` to the local `hub` machine use `hub.client.passThrough('hub', suffix, method, body, timeout)` (not `hub.client.call()`), preserving structured error bodies (`{ error, message }`) and using explicit timeouts:
  - `GET /v1/update/status`: timeout `10_000` ms.
  - `POST /v1/update/check`: timeout `60_000` ms (covers git fetch + `gh release view`).
  - `POST /v1/update/apply`: timeout `15_000` ms (local checks + detached spawn only; no network I/O).

#### Revision domain
- Add `updates: 0` to `hub.settingsRevs` in `viewer/app/hub.js`. Bump `hub.bumpSettingsRevision('updates')` whenever an update check, run, preference change, or deferred-pending transition occurs.
- In `GET /wheelchair/api/settings/updates`, compare the machine's persisted state timestamp (`updated_at` / `failed_at` / `last_checked_at`) against the last seen timestamp on `hub`; if it changed, bump `updates` revision.

#### Active-turn (idle) detection
- Export `activeTurns(hub)`: reads `await hub.allThreads()`, ignores `thread.archived`, and collects:
  1. Every session `s` in `thread.sessions || []` where `s.live === true` AND `s.status !== 'waiting'` (queued sessions waiting for provider capacity at `viewer/app/sessions.js:322-336` are not active turns) and any of:
     - `!s.ready` or `s.status === 'starting'`
     - `!s.turn_ended` (catches both `false` and `undefined` while a ready session is processing its first prompt)
     - `Array.isArray(s.queue) && s.queue.length > 0 && !isHeld(s)` (catches a prompt actively being submitted via `deliver()` in `viewer/app/sessions.js:568-599` before `turn_ended` flips to `false`, while NOT treating a session held for a usage limit, permission, or switch as active; `isHeld(s)` matches `viewer/app/sessions.js:559-561`: `Boolean(s.switching || s.permission_open || s.needs_open || (s.limited_until && Date.parse(s.limited_until) > Date.now()))`)
     - `Array.isArray(s.steps) && s.steps.some((step) => !step.ended_at)`
     - `Array.isArray(s.turns) && s.turns.some((turn) => !turn.ended_at)`
  2. Every side conversation (`aside`) in `thread.asides || []` where `Boolean(aside.turn)` OR (`aside.status === 'open' && Array.isArray(aside.pending) && aside.pending.length > 0 && !aside.failed`).
- Returns `{ busy: count > 0, count, threads: uniqueThreadSummaries }` where each summary has `{ id, title }`.
- Idle open threads whose live sessions are `ready: true`, `turn_ended: true`, with no deliverable queued prompts, no open steps/turns, and no active asides, plus capacity-queued `status: 'waiting'` sessions and limit-held idle sessions, do **not** count as busy.

#### Running-version verification in status (`GET /wheelchair/api/settings/updates`)
- Loads `auto_update` preference from `settings.load(hub)`.
- Queries `GET /v1/update/status` on the `hub` machine via `passThrough`. If the machine is unreachable, returns `200` with `state: 'error'`, `error_phase: 'status'`, `machine_unreachable: true`, `error: 'Hub machine service is unreachable'` (and `current_sha: hub.codeVersion`, `updates_revision`, `busy`, `enabled`, `channel`, `serving: null`).
- Computes `activeTurns(hub)`.
- **Restart verification**: If the machine reports `state === 'succeeded'` with a `to_sha`, compare `to_sha` against BOTH `hub.codeVersion` (running viewer boot commit) and `machineStatus.boot_sha` (running machine service boot commit):
  - If both equal `to_sha`: expose `state: 'up_to_date'`, `updated_at`, `current_sha: hub.codeVersion`, `current_label`.
  - If either running service still has a different boot commit: expose `state: 'error'`, `error_phase: 'run'`, `error: 'Update installed files, but wheelchair did not restart onto the new version. Restart wheelchair manually or check auto-update.log.'` and `update_available: true` so the user can retry.
- **Channel mismatch hiding**: If the persisted `channel` differs from the current `settings.auto_update.channel` AND the persisted state is a check outcome (`up_to_date`, `update_available`, `ahead_of_release`, or `state === 'error' && error_phase === 'check'`), hide the old channel's check fields (`state: 'idle'`, `update_available: false`, `ahead_of_release: false`, `target_sha: null`, `target_label: null`, `note: null`), clearing `error` and `error_phase` **only** when `error_phase !== 'run'` (so a preserved prior install failure remains visible across a channel switch). Never hide `state === 'updating'` or `error_phase === 'run'` when `channel` changes.
- Returns JSON:
  ```json
  {
    "enabled": true,
    "channel": "release",
    "serving": true,
    "current_sha": "<40-char hub.codeVersion>",
    "current_label": "v0.3.0",
    "state": "idle | checking | up_to_date | update_available | ahead_of_release | updating | error",
    "error_phase": "check | run | status | null",
    "machine_unreachable": false,
    "update_available": false,
    "ahead_of_release": false,
    "target_sha": null,
    "target_label": null,
    "last_failed_sha": null,
    "last_failed_error": null,
    "last_attempted_sha": null,
    "last_checked_at": "ISO-8601 | null",
    "updated_at": "ISO-8601 | null",
    "pending_auto_update": false,
    "deferred_reason": null,
    "note": null,
    "error": null,
    "busy": { "busy": false, "count": 0, "threads": [] },
    "updates_revision": "<bootId>:<seq>"
  }
  ```

#### Hub HTTP endpoints (`viewer/app/routes.js`, under `/wheelchair/api/settings/updates`)
1. `GET /wheelchair/api/settings/updates`: returns the status payload above.
2. `POST /wheelchair/api/settings/updates/check`:
   - Calls `POST /v1/update/check` on the `hub` machine with `{ channel: settings.auto_update.channel, hub_boot_sha: hub.codeVersion }`.
   - If the machine returns `409`, relays `409` with its `{ error, message }`.
   - Bumps `updates` revision and returns `200` with the refreshed status payload.
3. `POST /wheelchair/api/settings/updates/run`:
   - Accepts optional `{ force: boolean }` (default `false`; reject non-boolean with 400).
   - **Check-then-gate order**:
     1. Read `const before = (await settings.load(hub)).auto_update`. Run `POST /v1/update/check` on the `hub` machine with `{ channel: before.channel, hub_boot_sha: hub.codeVersion }` FIRST. If `409`, relay `409`. If check ended in `state === 'error' && error_phase === 'check'` or `!check.update_available`, bump `updates` revision and return `200` with the status payload (no restart).
     2. **Re-read preferences after network fetch**: load `const after = (await settings.load(hub)).auto_update`. If `after.channel !== before.channel`, bump `updates` revision and return `409` with `{ error: 'channel_changed', message: 'Update channel changed while checking. Press Update now again.' }`.
     3. Check `activeTurns(hub)` AFTER the network fetch finishes. If `busy` and `!force`, return `409` with `{ error: 'active_turns', message: 'An agent is currently mid-turn. Confirm to update anyway.', count, threads }`.
     4. Call `POST /v1/update/apply` on the `hub` machine with `{ channel: after.channel, expected_target: check.target_sha, target_label: check.target_label, target_tag: check.target_tag || null }` (fast local-only safety check + detached spawn).
     5. Relay `409` refusals (`dirty_tree`, `unpushed_commits`, `wrong_branch`, `not_serving`, `ahead_of_target`, `worktree_checkout`, `update_in_progress`) with their `{ error, message }` after bumping `updates` revision.
     6. On `202`, clear `pending_auto_update`, bump `updates` revision, and return `202` with the updating status payload.

#### Periodic scheduler (`viewer/app/hub.js`, `viewer/app/auto-update.js`)
- In `Hub` constructor, accept `updateCheckInterval` (default `Number(process.env.WHEELCHAIR_UPDATE_CHECK_MS ?? 3_600_000)`, i.e. 60 minutes).
- In `Hub.init()`, start `this.updateTimer = setInterval(() => { if (this.closed) return; launch('updatePromise', () => autoUpdate.periodicTick(this)); }, this.updateCheckInterval)` and call `.unref()`. Clear `this.updateTimer` and await `this.updatePromise` in `Hub.close()`.
- `periodicTick(hub)`:
  1. Load `const before = (await settings.load(hub)).auto_update`. If `!before.enabled`, clear `pending_auto_update` and return.
  2. Run `POST /v1/update/check` on the `hub` machine with `{ channel: before.channel, hub_boot_sha: hub.codeVersion }`.
  3. **Re-read preferences after network fetch**: load `const after = (await settings.load(hub)).auto_update`. If `!after.enabled` or `after.channel !== before.channel`, clear `pending_auto_update` and return without applying.
  4. If `!check.update_available` or `!check.serving` or (check.target_sha && check.last_attempted_sha === check.target_sha): clear `pending_auto_update`, bump `updates` revision, and return (never auto-apply on a non-serving hub, and never auto-retry a target commit that was already attempted and failed `install.sh` or failed to restart services — leave retrying that commit to manual **Update now**).
  5. Check `activeTurns(hub)` right after the fetch:
     - If idle: clear `pending_auto_update` and call `POST /v1/update/apply` with `{ channel: after.channel, expected_target: check.target_sha, target_label: check.target_label, target_tag: check.target_tag || null }`, then bump `updates` revision.
     - If busy: set `pending_auto_update = true` and `deferred_reason = 'Waiting for active turns to finish'`, bump `updates` revision, and do not apply yet.
- **Idle follow-through**: On `Hub.init()`'s existing 60-second `waitTimer`, call `autoUpdate.flushPending(hub)`. If `pending_auto_update` is true and `activeTurns(hub)` is now idle, run `periodicTick(hub)` (which re-checks preferences, target, serving, attempted-SHA skip, and idle state before applying).

### 3. Machine Service Update Endpoints & Detached Runner (`machine/service.js`, `machine/update-runner.js`, `machine/API.md`)

All `/v1/update/*` routes in `machine/service.js` require hub authentication (`await this.authorize(request, 'hub')`).

#### Checkout root on `MachineService`
- Initialize `this.root = options.root || ROOT` in `MachineService` constructor (`machine/service.js:50,325`), and use `this.root` when reading `this.version` (`git -C <this.root> rev-parse HEAD`) and in all `/v1/update/*` handlers.

#### Serving marker helper
- Helper `isServing()` reads `process.env.WHEELCHAIR_SERVING_FILE || path.join(os.homedir(), '.cache', 'agent-graphs', '.serving')` (matching `install.sh:36-37`, `install.sh:248-250`, and `viewer/server.js:1005,1031`).
- Returns `true` iff the file parses as JSON with `serve === true` and a non-empty string `origin`. Returns `false` otherwise.
- `GET /v1/update/status` and `POST /v1/update/check` include `serving: isServing()`.

#### In-process mutex, persisted state & stale-lock recovery
- `machine/service.js` holds an in-process boolean `this.updateOpInFlight = false`. Both `POST /v1/update/check` and `POST /v1/update/apply` check `this.updateOpInFlight` synchronously on entry, set it to `true` before any `await`, and clear it in `finally`. Concurrent calls receive `409` (`{ error: 'update_in_progress', message: 'An update check or install is already in progress.' }`).
- Persisted state file: `path.join(this.stateDir, 'auto-update-state.json')` written atomically (temp file + rename).
- Runner log file: `path.join(this.stateDir, 'auto-update.log')`.
- **Failure & attempt tracking**: `auto-update-state.json` persists:
  - `last_failed_sha` and `last_failed_error`: set when `install.sh` fails or stale-lock recovery triggers; preserved across `check` and `apply` `updating` writes; cleared **only** when `machine/update-runner.js` writes `state: 'succeeded'` after `install.sh` exits 0. Used by `check` so a failed install at the current SHA still sets `update_available: true`.
  - `last_attempted_sha`: set to `expected_target` whenever `POST /v1/update/apply` spawns the runner, and preserved across checks so `periodicTick` skips auto-retrying any commit already attempted (whether `install.sh` failed or services failed to restart).
- **Stale-lock recovery**: When reading state in `GET /v1/update/status`, `POST /v1/update/check`, or `POST /v1/update/apply`, if `state === 'updating'` and `pid` is present:
  - Test liveness with `process.kill(pid, 0)` (`ESRCH` = dead, `EPERM` = alive).
  - If the runner PID is dead (without having written a terminal `succeeded` or `error` record): never infer success from boot commits alone — mark `state: 'error'`, `error_phase: 'run'`, `last_failed_sha: target_sha`, `last_failed_error: 'Previous update stopped before finishing. Check auto-update.log and try again.'`, `failed_at: new Date().toISOString()`, `error: 'Previous update stopped before finishing. Check auto-update.log and try again.'` and persist.
- `GET /v1/update/status` always includes `boot_sha: this.version` and `serving: isServing()` alongside the persisted state.

#### Canonical clone guard
- Before `check` or `apply`, verify `this.root` is a canonical clone (matching `install/guard.sh`):
  - `fs.lstatSync(path.join(this.root, '.git')).isDirectory()` is true (not a linked worktree `.git` file), and `this.root` is not under `~/.local/state/wheelchair/worktrees`.
  - On violation, return `409` `{ error: 'worktree_checkout', message: 'Auto-update only runs from the canonical wheelchair checkout, not a worktree.' }`.

#### Shared ancestry helper (`atOrBehind`)
- Helper `isAncestor(root, a, b)` runs `git -C <root> merge-base --is-ancestor <a> <b>`:
  - Exit `0` → `true`.
  - Exit `1` → `false`.
  - Any other exit code or spawn error → throws a git error (never treated as `update_available`).
- Helper `atOrBehind(root, sha, target)` is `sha === target || isAncestor(root, sha, target)`.
- Helper `localMainSha(root)` returns `git -C <root> rev-parse --verify refs/heads/main` if `refs/heads/main` exists, else `null`.

#### `POST /v1/update/check` `{ channel: 'main' | 'release', hub_boot_sha?: string }`
- Validate `channel` is `'main'` or `'release'` (400 otherwise).
- Reject with `409 update_in_progress` if `this.updateOpInFlight` or persisted state is `updating` with a live runner PID.
- Read baselines: `hub_sha = (typeof body.hub_boot_sha === 'string' && /^[0-9a-f]{40}$/.test(body.hub_boot_sha)) ? body.hub_boot_sha : this.version`, `machine_sha = this.version`, `head_sha = git -C <this.root> rev-parse HEAD`, `main_sha = localMainSha(this.root)`, and existing `last_failed_sha`, `last_failed_error`, `last_attempted_sha` from `auto-update-state.json`.
- Resolve target without pruning or modifying local tags:
  - **`channel === 'main'`**:
    - Run `git -C <this.root> fetch --no-tags origin main` (timeout 30s). On failure, persist `state: 'error'`, `error_phase: 'check'`, `error: <plain message>`, `last_checked_at` (preserving `last_failed_sha`, `last_failed_error`, `last_attempted_sha`) and return `200`.
    - `target_sha = git -C <this.root> rev-parse FETCH_HEAD`.
    - `target_label = 'main@' + target_sha.slice(0, 7)`.
    - Check `atOrBehind` for `hub_sha`, `machine_sha`, `head_sha`, AND (if `main_sha`) `main_sha` against `target_sha`:
      - If any is NOT at or behind `target_sha`: `update_available = false`, `ahead_of_release = false`, `state = 'up_to_date'`, `note = 'Your wheelchair folder is ahead of origin/main; waiting until origin/main catches up.'`.
      - Else: `update_available = (target_sha !== hub_sha || target_sha !== machine_sha || target_sha !== head_sha || last_failed_sha === target_sha)` and `state = update_available ? 'update_available' : 'up_to_date'`.
  - **`channel === 'release'`**:
    - Single source of truth: run `gh release view --json tagName,isDraft,isPrerelease` in `this.root` (timeout 15s). Never fall back to local `git tag` lists.
    - If `gh` exits non-zero because no release exists (stderr matches `release not found`): `update_available = false`, `ahead_of_release = false`, `state = 'up_to_date'`, `note = 'No published releases found'`, `target_sha = null`, `target_label = null`.
    - If `gh` fails for any other reason (not installed, not logged in, network error): persist `state: 'error'`, `error_phase: 'check'`, `error: 'Could not check GitHub releases via gh: <first stderr line>'`, `last_checked_at` (preserving `last_failed_sha`, `last_failed_error`, `last_attempted_sha`), and return `200` with the error state.
    - Verify `!isDraft && !isPrerelease` and `tagName` is non-empty; fetch only that tag via `git -C <this.root> fetch --no-tags origin tag <tagName>` (timeout 30s; never `--prune-tags`). **Check exit code**: on non-zero exit or timeout, persist `state: 'error'`, `error_phase: 'check'`, `error: 'Could not fetch release tag ' + tagName + ': <first stderr line>'`, `last_checked_at` (preserving `last_failed_sha`, `last_failed_error`, `last_attempted_sha`) and return `200` without calling `rev-list`.
    - Resolve `target_sha = git -C <this.root> rev-list -n 1 refs/tags/<tagName>` and `target_label = tagName`, `target_tag = tagName`.
    - **No-downgrade ancestry check across `hub_sha`, `machine_sha`, AND `head_sha`**:
      - If `!atOrBehind(hub_sha, target_sha) || !atOrBehind(machine_sha, target_sha) || !atOrBehind(head_sha, target_sha)`:
        - If `isAncestor(target_sha, hub_sha) || isAncestor(target_sha, machine_sha) || isAncestor(target_sha, head_sha)`: `update_available = false`, `ahead_of_release = true`, `state = 'ahead_of_release'`, `note = 'Ahead of latest release (' + tagName + '). Switch to Main to pull latest commits, or wait for the next newer release.'`.
        - Else (divergent history): `update_available = false`, `ahead_of_release = true`, `state = 'ahead_of_release'`, `note = 'Current commit is not an ancestor of ' + tagName + '. Waiting for a newer release instead of overwriting.'`.
      - Else (running services and checkout are all at or behind `target_sha`):
        - `update_available = (target_sha !== hub_sha || target_sha !== machine_sha || target_sha !== head_sha || last_failed_sha === target_sha)`.
        - `ahead_of_release = false`.
        - `state = update_available ? 'update_available' : 'up_to_date'`.
- Compute `current_label`: exact `v*` tag pointing at `hub_sha` (`git tag --points-at <hub_sha> 'v*'`), else `main@${hub_sha.slice(0, 7)}` if `hub_sha === head_sha` and on branch `main`, else `hub_sha.slice(0, 7)`.
- **Preserving failure reason on clean check**: when `update_available` is true AND `target_sha` is non-null AND `last_attempted_sha === target_sha`, preserve `error: last_failed_error || 'Previous update to ' + target_label + ' did not finish restarting. Press Update now to retry.'` and `error_phase: 'run'` alongside `state: 'update_available'` (so hourly checks never erase why auto-update is waiting for manual retry). Otherwise set `error: null`, `error_phase: null`.
- Persist updated check fields (preserving `last_failed_sha`, `last_failed_error`, `last_attempted_sha`) to `auto-update-state.json` and return `200` (with `serving: isServing()`).

#### `POST /v1/update/apply` `{ channel: 'main' | 'release', expected_target: string, target_label: string, target_tag?: string | null }`
- Performs NO network I/O (uses the commit already fetched by `/v1/update/check`).
- Guarded by `this.updateOpInFlight`, canonical-clone guard, and live-PID lock check (`409` if busy).
- Validate `channel` (`'main' | 'release'`), `expected_target` (40-char hex commit present locally via `git cat-file -t <expected_target>` === `'commit'`), and `target_tag` (when `channel === 'release'`, must resolve locally to `expected_target`).
- **Safety checks before checkout**:
  1. **Serving mode required**: check `isServing()` (`~/.cache/agent-graphs/.serving` has `serve: true` and non-empty `origin`). If false, return `409` `{ error: 'not_serving', message: 'Auto-update requires wheelchair to run as a background service. Run ./install.sh --serve on the hub machine first.' }`.
  2. **Allowed branch**: read `from_branch` (`git symbolic-ref --short HEAD`, or `null` if detached). If `from_branch !== null && from_branch !== 'main'`, persist `state: 'error'`, `error_phase: 'run'` and return `409` `{ error: 'wrong_branch', message: 'The wheelchair folder is on branch "' + from_branch + '". Switch it back to main before updating.' }`.
  3. **Clean working tree**: `git -C <this.root> status --porcelain --untracked-files=no` must be empty, and none of `.git/MERGE_HEAD`, `.git/REBASE_HEAD`, `.git/CHERRY_PICK_HEAD`, `.git/rebase-merge`, `.git/rebase-apply` may exist. On violation, persist `state: 'error'`, `error_phase: 'run'` and return `409` `{ error: 'dirty_tree', message: 'Local uncommitted changes in the wheelchair folder would be overwritten. Commit or stash them before updating.' }`.
  4. **Unpushed local commits guard**: helper `isPublished(ref)` is true if `git branch -r --contains <ref>` is non-empty OR `git tag --points-at <ref>` is non-empty. Check `HEAD`, and (when `channel === 'main'` and `refs/heads/main` exists) `refs/heads/main`. On violation, persist `state: 'error'`, `error_phase: 'run'` and return `409` `{ error: 'unpushed_commits', message: 'There are local commits in the wheelchair folder that are not on origin. Push or remove them before updating.' }`.
  5. **No-downgrade ancestry re-check**: verify `atOrBehind(this.root, head_sha, expected_target)` AND (when `channel === 'main'` and `main_sha` exists) `atOrBehind(this.root, main_sha, expected_target)`. On violation, persist `state: 'error'`, `error_phase: 'run'` and return `409` `{ error: 'ahead_of_target', message: 'The wheelchair folder is ahead of the target version; refusing to downgrade.' }`.
- Record `from_sha` (`git rev-parse HEAD`) and preserve existing `last_failed_sha` and `last_failed_error`.
- Spawn `node <this.root>/machine/update-runner.js` detached (`detached: true`, `stdio: 'ignore'`, `env: process.env`) with args `--root <this.root> --state-file <stateFile> --log-file <logFile> --channel <channel> --target-sha <expected_target> --target-label <target_label> --from-sha <from_sha>` (plus `--target-tag <target_tag>` when `channel === 'release'`), and call `child.unref()`.
- Atomically persist `{ state: 'updating', pid: child.pid, started_at, channel, from_sha, target_sha: expected_target, target_label, boot_sha: this.version, last_attempted_sha: expected_target, last_failed_sha: existingLastFailedSha, last_failed_error: existingLastFailedError, error: null, error_phase: null }` BEFORE releasing `this.updateOpInFlight`, and return `202`.

#### Detached Runner (`machine/update-runner.js`)
- Runs independently of `wheelchair-machine` and `wheelchair-viewer`, surviving `systemctl --user restart wheelchair-viewer.service wheelchair-machine.service` (`KillMode=process`, `install.sh:472`) and macOS `launchctl bootout/bootstrap` (`AbandonProcessGroup=true`, `install.sh:400`).
- **Token-scrubbed logging**: captures stdout and stderr of child commands (`git` and `install.sh`) and scrubs any sign-in token parameters (`/[?&]token=[^\s&'"]+/gi` → `?token=[redacted]`) before appending to `--log-file` (`auto-update.log`), so the viewer sign-in token printed by `install.sh` (`install.sh:491`, `viewer/server.js:2357`) is never written to disk.
- Steps:
  1. Re-run the allowed-branch, clean-tree, unpushed-commit, and `atOrBehind` ancestry checks (`HEAD`, and `refs/heads/main` on `main` channel); abort and write `state: 'error'`, `error_phase: 'run'`, `last_attempted_sha: target_sha`, `last_failed_sha: target_sha`, `last_failed_error: <reason>` on violation.
  2. Checkout target (skip checkout if `HEAD` is already at `target_sha` on the right ref):
     - `channel === 'main'`: `git -C <root> checkout -B main <target_sha>`
     - `channel === 'release'`: `git -C <root> checkout --detach <target_tag>`
  3. Run `bash <root>/install.sh` (configurable via `WHEELCHAIR_UPDATE_INSTALL_CMD` for tests) with `stdin: 'ignore'` (non-TTY so `has_terminal()` is false and no interactive prompts run).
  4. On non-zero exit from git or `install.sh`:
     - Do **not** roll back the git checkout.
     - Atomically write `{ state: 'error', error_phase: 'run', error: <plain scrubbed summary>, failed_at, channel, from_sha, target_sha, target_label, last_attempted_sha: target_sha, last_failed_sha: target_sha, last_failed_error: <plain scrubbed summary> }` to `--state-file` and exit non-zero.
  5. On exit 0:
     - Atomically write `{ state: 'succeeded', updated_at, last_checked_at: updated_at, channel, from_sha, to_sha: target_sha, target_label, current_sha: target_sha, current_label: target_label, update_available: false, ahead_of_release: false, last_attempted_sha: target_sha, last_failed_sha: null, last_failed_error: null, error: null, error_phase: null }` to `--state-file` and exit 0.

### 4. Settings Page UI (`viewer/pages/settings.js`, `viewer/pages/settings.css`)

- Add a 9th category to `CATEGORIES` in `viewer/pages/settings.js`:
  `{ key: 'updates', title: 'Updates', line: 'Auto-update, release channel and manual updates', lede: 'Keep wheelchair up to date on the hub machine.', note: true, blocks: ['updates'] }`
- Wire the `updates` revision domain into `pollRevision` so changes to `updates` revision refresh the `updates` block automatically. Additionally, while the `updates` category is open and visible (`!document.hidden`), refresh `GET /wheelchair/api/settings/updates` on the existing 5-second Settings poll tick (and on category open / visibility regain) so an already-open Updates tab always discovers a detached runner's terminal write even if it missed `updating`.
- Render the `updates` block following the agreed mockups (`mockup-updates-mobile.html` and `mockup-updates-desktop.html`), reusing the mockups' `.alert` and `.status` card styling for all notices and error states:
  - **Update settings** box:
    - **Auto-update** switch (`role="switch"`, `aria-checked`) calling `PUT /wheelchair/api/settings/preferences` with `{ auto_update: { enabled } }`.
    - **Update channel** segmented radiogroup (`Main (latest changes)` / `Releases only`) calling `PUT /wheelchair/api/settings/preferences` with `{ auto_update: { channel } }`.
  - **Update status** box:
    - When `serving === false`, show an inline `.alert` notice: `"Auto-update requires wheelchair to run as a background service. Run ./install.sh --serve on the hub machine to enable it."` and disable **Update now** (Check now still works).
    - Status indicator dot + headline (`Up to date · <label>`, `Update available: <label>`, `Ahead of latest release (<label>)`, `Updating to <label>…`, `Restarting wheelchair…`, `Update failed`) and subtitle (`Current version: … · Last checked …`, plus `note` when present, plus `Waiting for active turns to finish` when `pending_auto_update` is true).
    - Inline `.alert` error box whenever `error` is non-null (both when `state === 'error'` AND when `state === 'update_available'` with a preserved prior-install failure reason). Append `"Auto-update won't retry this version automatically — press Update now to retry."` **only** when `enabled === true && Boolean(target_sha) && last_attempted_sha === target_sha`.
    - Inline mid-turn `.alert` warning banner when **Update now** returns `409 active_turns`, showing how many agents are mid-turn with **Update anyway** (`POST /wheelchair/api/settings/updates/run` with `{ force: true }`) and **Cancel** buttons.
    - Actions row: primary **Update now** button (disabled while checking, updating, when `serving === false`, or when `ahead_of_release` is true with no update available) and secondary **Check now** button (disabled while checking or updating).
  - **Restart reconnect handling**: while `state === 'updating'`, poll `GET /wheelchair/api/settings/updates` every 3 seconds using an `AbortController` with a 10-second per-request timeout (so a hung TCP connection aborts instead of stalling indefinitely).
    - On a network fetch failure/abort (viewer restarting) OR a response with `machine_unreachable: true` (viewer restarted before machine finished restarting), start a 90-second reconnect deadline (if not already started) and show `"Restarting wheelchair…"`. Reset the reconnect deadline if a healthy `state === 'updating'` response arrives (so a long `install.sh` dependency download never consumes the 90-second restart grace window).
    - Once both hub and machine answer with a reachable terminal state (`state !== 'updating' && !machine_unreachable`), reload the page if the `updates_revision` boot id changed, or repaint the final status otherwise (never reload while `state === 'updating'`, so the reconnect loop stays intact across the machine restart).
    - **90-second timeout**: if the 90-second reconnect deadline expires while still unreachable or `machine_unreachable: true`, stop polling, show the inline `.alert` error `"Wheelchair did not come back within 90 seconds. Reload the page or check the hub machine."`, and re-enable **Check now** and **Update now** alongside a **Reload page** button.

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
- `npm --prefix viewer run test:browser -- app-updates.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| A user starting a new agent turn during the brief `install.sh` execution window (after idle check + runner spawn, before `install.sh` restarts services) may experience a service restart mid-turn. | Splitting check and apply eliminates the 45s fetch window; `install.sh` is a standalone shell script that should not be coupled to hub HTTP callbacks, and tmux agent processes survive `KillMode=process` / `AbandonProcessGroup=true`. | review-round-1 |
| Rare path: a detached `update-runner.js` exiting before `machine/service.js` finishes writing its `updating` state file could have its terminal status overwritten by the parent's `updating` write, causing stale-lock recovery to report an unexpected stop. | Requires the entire git checkout + `install.sh` run (seconds) to finish before a single atomic write in the parent (milliseconds); recoverable by pressing Update now again. | review-round-3 |
| Rare path: a stale local branch in the canonical clone whose exact name collides with a published GitHub release tag (`v*`) could be checked out by `git checkout --detach <tag>` instead of `refs/tags/<tag>`. | Wheelchair and normal use never create local branches named identically to release tags in the canonical clone. | verification-2 |
| Rare path: if `wheelchair-machine` stops in the millisecond window between returning `202` on `POST /v1/update/apply` and the hub's immediate follow-up `GET /v1/update/status`, the UI shows "Update status unavailable" instead of entering the restart watch. | Sub-second race (`realism.md`); `install.sh` runs for seconds before restarting services, and pressing Check now recovers. | verification-2 |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | `gh` fallback to `git tag -l 'v*'` could install an unpublished tag | upheld | Removed local-tag fallback; `gh release view` is the sole release source (Decision #9, Spec §3) |
| intent | minor | Default `'release'` channel on a clone ahead on `main` makes Update now a silent no-op | upheld | Added clear `note` explaining why Update now is disabled and how to switch to Main (Spec §3, §4) |
| intent | minor | Idle check only runs before apply, leaving an install-time restart window | upheld | Split check and apply so idle check runs after fetch right before spawn; documented remaining `install.sh` window in Accepted Risks |
| intent | minor | `git checkout -B main` checks only `HEAD` for unpushed commits, risking local `main` commits | upheld | Added `refs/heads/main` to the unpushed-commit guard when on `main` channel (Spec §3) |
| mechanics | blocking | Failed install leaves Git at target so next Update now reports up to date | upheld | Compare against running boot commits (`hub_boot_sha` / `this.version`) and roll back checkout on `install.sh` failure (Spec §3) |
| mechanics | blocking | Installer exit 0 / matching Git HEAD cannot prove services restarted; stale-lock recovery used Git HEAD | upheld | Stale-lock recovery checks `this.version` (boot commit), and hub status verifies both `hub.codeVersion` and `machine.boot_sha` equal `to_sha` (Spec §2, §3) |
| mechanics | blocking | Release ancestry checked only one direction and treated git errors as permission to install | upheld | Added explicit `isAncestor` exit-code handling (0/1/error) and bidirectional ancestry check rejecting divergent commits (Spec §3) |
| mechanics | blocking | Release fallback to tags + `--limit 20` truncation | upheld | Replaced with `gh release view --json tagName,isDraft,isPrerelease` with no tag fallback (Spec §3) |
| mechanics | blocking | Unpushed-commit check validated `HEAD` only before `checkout -B main` | upheld | Check both `HEAD` and `refs/heads/main` before `checkout -B main` (Spec §3) |
| mechanics | major | Idle predicate missed ready sessions on first prompt (`!turn_ended`) and running asides | upheld | Updated `activeTurns` to check `!s.turn_ended`, open `s.turns`, and active/pending `thread.asides` (Spec §2) |
| mechanics | major | New turn could start during 45s fetch/release lookup after idle check | upheld | Split check (network) before idle check and apply (local-only with `expected_target`) (Spec §2, §3) |
| mechanics | major | Disabling auto-update or switching channels mid-tick could install old channel | upheld | Re-read `settings.load(hub)` after check returns in `periodicTick` before applying (Spec §2) |
| mechanics | major | Race between concurrent manual/scheduled requests before runner PID recorded | upheld | Added synchronous in-process `updateOpInFlight` mutex in `machine/service.js` held until lock is persisted (Spec §3) |
| mechanics | major | `git fetch --prune-tags` could delete local-only tags | upheld | Replaced with `git fetch --no-tags origin main` and `git fetch --no-tags origin tag <tagName>` (Spec §3) |
| mechanics | major | `MachineClient.call()` has 5s default timeout and discards structured refusal bodies | upheld | Specified `hub.client.passThrough` with explicit timeouts (10s/60s/15s) preserving refusal bodies (Spec §2) |
| mechanics | minor | UI might miss detached runner's terminal write if it missed `updating` state | upheld | Fetch status on Updates category open/visibility and bump `updates` revision when persisted timestamp advances (Spec §2, §4) |
| mechanics | minor | Playwright command did not use `npm --prefix viewer run test:browser -- app-updates.spec.js` | upheld | Fixed Validation Commands to use `npm --prefix viewer run test:browser -- app-updates.spec.js` (Spec Validation Commands) |

### Round 2 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** Machine client `passThrough`, expanded `activeTurns`, split check/apply, boot-commit verification, `updateOpInFlight` mutex, `gh release view`, `--no-tags` fetch, bidirectional `isAncestor`, `refs/heads/main` unpushed guard, Playwright command.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | major | Non-serving machine has viewer stopped by `install.sh` without restart | upheld | Added `serving.json` (`serve: true`) guard before `apply` (Decision #10, Spec §3) |
| intent | minor | Redundant §1 in-memory channel cache clearing duplicated §2 persisted-channel check | upheld | Removed redundant §1 in-memory clearing; kept §2 persisted-channel check + `updates` revision bump (Spec §1) |
| intent | minor | `checkout -B main` silently switches clone off another pushed branch | upheld | Added `wrong_branch` guard refusing non-`main` checked-out branches before `apply` (Decision #10, Spec §3) |
| mechanics | blocking | Partial restart (viewer + checkout at target, machine still on old commit) caused next check to report up to date | upheld | Compare `target_sha` against all three (`hub_sha`, `machine_sha`, `head_sha`) in `/v1/update/check` (Spec §3) |
| mechanics | blocking | Failed install rollback could revert checkout underneath an already-restarted viewer | upheld | Removed git checkout rollback on `install.sh` failure; retry is driven by boot-commit comparison (Decision #10, Spec §3) |
| mechanics | blocking | Release retry shortcut bypassed no-downgrade ancestry check | upheld | Check `atOrBehind` for BOTH `hub_sha` and `machine_sha` before setting `update_available` (Spec §3) |
| mechanics | major | Manual `/run` did not re-read preferences after network fetch | upheld | Added post-check preference re-read in `/run`, returning `409 channel_changed` if channel changed mid-fetch (Spec §2) |
| mechanics | blocking | `activeTurns` counted capacity-queued `status: 'waiting'` sessions as active turns | upheld | Excluded `s.status === 'waiting'` from `activeTurns` (Spec §2) |
| mechanics | blocking | `viewer/server.js` lazily initializes `Hub`, so `--service` mode never starts `updateTimer` until a request arrives | upheld | Added eager `ensureApp()` call at startup when `config.service` is true (Decision #10, Spec §2) |
| mechanics | major | Viewer answering before machine finishes restarting returned terminal error and stopped 3s UI polling | upheld | Added `machine_unreachable: true` flag and 90-second restart grace window in UI polling (Spec §2, §4) |

### Round 3 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:** Eager `ensureApp()` in `--service` mode, `status !== 'waiting'` in `activeTurns`, `machine_unreachable` + 90s grace window, post-fetch `channel_changed` in `/run`, serving + `wrong_branch` guards, 3-way `hub_sha`/`machine_sha`/`head_sha` comparison, removed rollback.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | blocking | Serving guard read `~/.cache/wheelchair/serving.json` instead of `~/.cache/agent-graphs/.serving` with non-empty `origin` | upheld | Fixed `isServing()` to read `~/.cache/agent-graphs/.serving` checking `serve === true` and non-empty `origin` (Decision #11, Spec §3) |
| intent | minor | `not_serving` message said `./install.sh` instead of `./install.sh --serve` | upheld | Updated message in Spec §3 and §4 to `./install.sh --serve` |
| intent | minor | On a non-serving hub, hourly `periodicTick` called `apply` and overwrote status with `not_serving` error | upheld | Exposed `serving: isServing()` in status/check, skipped `apply` in `periodicTick` when `!serving`, and added non-serving UI notice in §4 |
| intent | minor | `main` channel lacked an ahead-of-target check and could move `main` backwards | upheld | Added `atOrBehind` check across `hub_sha`, `machine_sha`, and `head_sha` on `main` channel too (Spec §3) |
| mechanics | blocking | Serving guard read nonexistent file and omitted non-empty `origin` check | upheld | Fixed in `isServing()` (same as intent finding above; Spec §3) |
| mechanics | blocking | Release ancestry gate omitted `head_sha`, allowing downgrade after a failed Main install | upheld | Extended release `atOrBehind` check to cover `hub_sha`, `machine_sha`, AND `head_sha` (Spec §3) |
| mechanics | blocking | Stale-lock recovery inferred success from boot commits and next check erased failed-install retryability | upheld | Added explicit `last_failed_sha` tracking; stale-lock recovery always marks dead runner as error; check preserves `last_failed_sha` until runner succeeds (Spec §3) |
| mechanics | blocking | Idle gate missed prompts in `s.queue` during submission before `turn_ended` flipped | upheld | Added `s.queue?.length > 0` to `activeTurns` (Spec §2) |
| mechanics | blocking | Redirecting `install.sh` stdout to `auto-update.log` leaked the viewer sign-in token URL | upheld | Runner captures stdout/stderr and scrubs `?token=...` before writing `auto-update.log` (Decision #11, Spec §3) |
| mechanics | major | Changing channel during an active install masked `state: 'updating'` as `idle` | upheld | Scoped channel-mismatch hiding to check states only (`up_to_date`, `update_available`, `ahead_of_release`), never hiding `updating` or run errors (Spec §2) |
| mechanics | major | 90-second reconnect grace window lacked terminal timeout UI behavior | upheld | Added 90-second timeout error banner, re-enabled actions, and Reload page button (Spec §4) |
| mechanics | minor | Rare path: runner could write terminal result before parent writes `updating` PID | accepted-risk | Recorded in Accepted Risks (`realism.md` sub-second race; recoverable via retry) |

### Round 4 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:** `.serving` path + non-empty `origin` + `./install.sh --serve`, `serving` in status + `periodicTick` skip, `atOrBehind` across all 3 SHAs on both channels, `last_failed_sha` + strict stale-lock recovery, `s.queue` in `activeTurns`, token scrubbing in runner log, channel-mismatch scoping, 90s timeout UI.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | `periodicTick` auto-retried `last_failed_sha` every idle hour | upheld | Added `check.last_failed_sha === check.target_sha` skip to `periodicTick`, leaving retry to manual Update now (Spec §2) |
| mechanics | blocking | `apply` and `update-runner.js` did not recheck `atOrBehind` ancestry against live `HEAD` | upheld | Added `atOrBehind` re-check in `POST /v1/update/apply` and `machine/update-runner.js` step 1 (Spec §3) |
| mechanics | major | Switching to Main from detached release could move local `main` backward because `refs/heads/main` was omitted from `atOrBehind` | upheld | Included `refs/heads/main` (when it exists) in `atOrBehind` on `main` channel across check, apply, and runner (Spec §3) |
| mechanics | major | Counting every non-empty `s.queue` as active blocked auto-updates when a session was held for a provider limit | upheld | Scoped `s.queue` check in `activeTurns` to `!isHeld(s)` matching `sessions.js:559-561` (Spec §2) |
| mechanics | minor | Starting 90s reconnect deadline when `updating` begins could time out during a slow `install.sh` dependency download | upheld | Start 90s reconnect deadline only on first disconnect/`machine_unreachable` and reset it on any healthy `updating` response (Spec §4) |
| mechanics | minor | Switching from Releases to Main left a GitHub release lookup error displayed under Main | upheld | Added `error_phase: 'check' | 'run' | 'status'` so channel mismatch hides stale `check` errors while preserving `run` errors (Spec §2, §3) |
| mechanics | minor | `apply` cleared `last_failed_sha` when writing `updating`, contradicting runner-only clearing | upheld | Preserved `existingLastFailedSha` in `apply`'s `updating` write; only runner exit 0 clears it (Spec §3) |

### Round 5 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:** `!isHeld(s)` on `s.queue`, `error_phase`, `periodicTick` failed-SHA skip, `refs/heads/main` in `atOrBehind`, `atOrBehind` re-check in apply/runner, preserved `last_failed_sha` in apply, reconnect deadline on first disconnect.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | major | Clean check wiped `error`/`error_phase` when `last_failed_sha === target_sha`, hiding why auto-update skipped retry | upheld | Persisted `last_failed_error` and preserved `error` + `error_phase: 'run'` on clean check when `last_failed_sha === target_sha` or `last_attempted_sha === target_sha`, shown in UI (Spec §2, §3, §4) |
| mechanics | blocking | `MachineService` uses module constant `ROOT`, not `this.root` | upheld | Explicitly initialize `this.root = options.root || ROOT` in `MachineService` constructor (`machine/service.js:50,325`) (Spec §3) |
| mechanics | major | Scheduled check erased installer failure reason before failed-SHA guard skipped retry | upheld | Same fix as intent finding above (`last_failed_error` preserved on clean check; Spec §3, §4) |
| mechanics | major | Restart verification failure after exit 0 cleared `last_failed_sha` and let `periodicTick` retry every hour | upheld | Added `last_attempted_sha` persisted on `apply` and skipped by `periodicTick` alongside `last_failed_sha` (Spec §2, §3) |
| mechanics | major | Hung status fetch during reconnect had no request timeout, blocking the 90s reconnect deadline | upheld | Added 10-second `AbortController` timeout per 3s reconnect status poll in `viewer/pages/settings.js` (Spec §4) |
| mechanics | minor | Already-open Updates tab that missed `updating` could miss terminal write without visibility change | upheld | Refresh `GET /wheelchair/api/settings/updates` on the existing 5s Settings poll tick while the Updates category is open and visible (Spec §4) |

### Round 6 — 2026-11-30

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:** `this.root = options.root || ROOT`, `last_failed_error` and `last_attempted_sha`, preserved prior-run error on clean check, 10s `AbortController` timeout on reconnect poll, 5s Updates refresh when tab is open and visible.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | `periodicTick` and preserved-error checks tested both `last_failed_sha` and `last_attempted_sha`, though `last_attempted_sha` covers both | upheld | Simplified both checks to `last_attempted_sha === target_sha`, keeping `last_failed_sha` solely for `update_available` (Spec §2, §3) |
| intent | minor | Added notices (not-serving, won't-retry, 90s timeout) not explicitly tied to existing mockup styles | upheld | Specified reusing the mockups' `.alert` and `.status` card styling for all notices and error states (Spec §4) |
| mechanics | major | Switching channels cleared preserved `run` error attached to `state: 'update_available'` | downgraded (minor) | Does not lose user work or a decision; fixed in Spec §2 to preserve `error`/`error_phase` whenever `error_phase === 'run'` |
| mechanics | major | Reconnect rule could reload Settings on viewer boot-id change while machine still reported `updating` | downgraded (minor) | Reloaded page immediately fetches status and resumes polling without losing work; fixed in Spec §4 to reload only once `state !== 'updating' && !machine_unreachable` |
| mechanics | major | Release check lacked an explicit failure branch on `git fetch --no-tags origin tag <tagName>` | downgraded (minor) | Requires a network drop between `gh` and `git fetch` plus a stale local tag of the same name; fixed in Spec §3 with an explicit exit-code check before `rev-list` |
| mechanics | minor | Retry warning could match when both `target_sha` and `last_attempted_sha` are `null` | upheld | Required `enabled === true && Boolean(target_sha) && last_attempted_sha === target_sha` (Spec §4) |
| mechanics | minor | Disabling auto-update while waiting for active turns left `pending_auto_update` shown until idle | upheld | Clear `pending_auto_update` and `deferred_reason` immediately when `PUT /settings/preferences` sets `enabled: false` (Spec §1) |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | Machine service `/v1/update/*` endpoints, detached runner `machine/update-runner.js`, docs & tests | `machine/service.js`, `machine/update-runner.js`, `machine/API.md`, `machine/AGENTS.md`, `machine/test/update.test.js` | standard (gpt / gpt-6.1-terra) | `wc-e2552a8c5239-worker` | `node --test machine/test/update.test.js`; `node --test machine/test/name-guard.test.js` | done |
| T2 | Hub `auto_update` settings, update controller, routes, scheduler, eager `--service` init, docs & tests | `viewer/app/settings.js`, `viewer/app/auto-update.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/server.js`, `viewer/AGENTS.md`, `viewer/app/API.md`, `viewer/test/app-settings.test.js`, `viewer/test/app-auto-update.test.js` | standard (gpt / gpt-6.1-terra) | `wc-e2552a8c5239-worker-2` | `node --test viewer/test/app-settings.test.js`; `node --test viewer/test/app-auto-update.test.js`; `node --test machine/test/name-guard.test.js` | done |
| T3 | Settings page Updates category UI matching mobile & desktop mockups + Playwright spec & screenshots | `viewer/pages/settings.js`, `viewer/pages/settings.css`, `viewer/test/app-updates.spec.js`, `viewer/test/app-settings.spec.js` | standard (claude / claude-sonnet-5-5) | `wc-e2552a8c5239-worker-3` | `npm --prefix viewer run test:browser -- app-updates.spec.js`; `npm --prefix viewer run test:browser -- app-settings.spec.js`; `node --test machine/test/name-guard.test.js` | done |

## Log

- 2026-11-30: `IDEA.md` confirmed (`mode: thorough`). Checked `session leads`: no overlapping active threads. Checked `gh release list`: real GitHub releases exist (`v0.1.0`, `v0.2.0`, `v0.3.0`).
- 2026-11-30: Q1 answered — check periodically and auto-update when idle.
- 2026-11-30: Designer posted mobile and desktop mockups; posted both artifact cards.
- 2026-11-30: Q2 answered — wait for active turns to finish; Update now warns and confirms if busy. Settled Watch List #1 via scout (`install.sh:236-242,400,472`).
- 2026-11-30: Q3 answered — hub machine only. Messaged designer to remove multi-machine status rows from mockups.
- 2026-11-30: Q4 answered — wait for next newer release (no automatic downgrade). Watch List is now empty.
- 2026-11-30: Overlap with `d1205f545b2a` settled — keep plan as-is (Decision #7).
- 2026-11-30: Collin agreed to refreshed hub-only mockups (Decision #8). Stopped designer. Ran pre-review `session leads` check: no new overlaps. Set `status: ready-for-review` and started Review Round 1.
- 2026-11-30: Triaged Round 1 (17 findings, all upheld and resolved in Spec). Started Review Round 2.
- 2026-11-30: Triaged Round 2 (10 findings, all upheld and resolved in Spec). Started Review Round 3.
- 2026-11-30: Triaged Round 3 (11 upheld findings resolved in Spec, 1 rare-path accepted risk). Reached 3-round review budget; Collin chose to run another review pass (Thorough), resetting budget.
- 2026-11-30: Triaged Round 4 (7 upheld findings resolved in Spec). Started Review Round 5.
- 2026-11-30: Triaged Round 5 (6 upheld findings resolved in Spec). Started Review Round 6.
- 2026-11-30: Round 6 clean (0 blocking, 0 upheld major; 3 downgraded majors and 4 minors all fixed in Spec). Added Mermaid overview diagram, set `status: approved`. Ready check passed (`wc.js session list` ok, `codex/preflight.sh` fresh with 84h remaining). Posting approval card.
- 2026-11-30 — Choice: T1, machine/service.js: invalid release metadata is reported as a check error because the specification requires validation without prescribing its message.
- 2026-11-30 — T1 accepted (band: bigger-scout): merged `wc-e2552a8c5239-w1` (`machine/service.js`, `machine/update-runner.js`, `machine/API.md`, `machine/AGENTS.md`, `machine/test/update.test.js`); validation passed (`update.test.js` 1/1, `name-guard.test.js` 2/2).
- 2026-11-30 — Choice: T2, viewer/app/auto-update.js: A transport failure during manual check or run returns the refreshed status payload so the UI can display the existing machine-unreachable state.
- 2026-11-30 — Choice: T2, viewer/app/auto-update.js: Timestamp tracking compares all three persisted timestamps together so a change in any one advances the revision.
- 2026-11-30 — T2 accepted (band: bigger-scout): merged `wc-e2552a8c5239-w2` (`viewer/app/settings.js`, `viewer/app/auto-update.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/server.js`, `viewer/AGENTS.md`, `viewer/app/API.md`, `viewer/test/app-settings.test.js`, `viewer/test/app-auto-update.test.js`); validation passed (`app-settings.test.js` 31/31, `app-auto-update.test.js` 7/7, `name-guard.test.js` 2/2).
- 2026-11-30 — Choice: T3, viewer/pages/settings.js: alert titles are "Update stopped" (run/refused), "Update check failed" (check), and "Update status unavailable" (status); not-serving and timeout notices have no title.
- 2026-11-30 — Choice: T3, viewer/pages/settings.js: mid-turn banner placed under status card with agent count, optional "Working in:" line, Cancel then Update anyway; leaving category drops watch/confirmation and returning mid-update restarts watch.
- 2026-11-30 — Choice: T3, viewer/pages/settings.js: 90s timeout headline reads "Wheelchair has not come back" and stops status reads until action or category reopen; `machine_unreachable` on run starts 90s reconnect immediately; Update now stays enabled when up to date; preference saves show "Saved" in page note.
- 2026-11-30 — Choice: T3, viewer/pages/settings.css & viewer/test/app-updates.spec.js: pill switch matches mockup with `--line-2` off state; screenshots write to `WC_SHOTS_DIR` when set.
- 2026-11-30 — T3 accepted (band: bigger-scout): posted mobile & desktop screenshot image cards; merged `wc-e2552a8c5239-w3` (`viewer/pages/settings.js`, `viewer/pages/settings.css`, `viewer/test/app-updates.spec.js`); updated `viewer/test/app-settings.spec.js` for 9th category (`updates`).
- 2026-11-30 — Choice: R1-2, viewer/pages/settings.css: placed `.status button.primary` directly below `.status button.link` and retained existing `padding`/`white-space` on `.seg-radio button`.
- 2026-11-30 — R1-2 accepted (band: scout): merged `wc-e2552a8c5239-w5` (`viewer/pages/settings.css`).
- 2026-11-30 — Choice: R1-3, viewer/test/firefox-specs.js: placed `'app-updates.spec.js'` at the end of the unsorted list.
- 2026-11-30 — R1-3 accepted (band: scout): merged `wc-e2552a8c5239-w6` (`viewer/test/firefox-specs.js`; 24/24 Chromium+Firefox).
- 2026-11-30 — Choice: R1-1, viewer/test/app-updates.spec.js: also asserted target is absent from failed-update subtitle when `update_available: false`.
- 2026-11-30 — R1-1 accepted (band: scout): posted R1-1 screenshot image cards; merged `wc-e2552a8c5239-w4` (`viewer/pages/settings.js`, `viewer/test/app-updates.spec.js`).
- 2026-11-30 — Choice: R2-1, viewer/test/background-settings-surfaces.spec.js: added wait for `.status-sub` under `[data-block="updates"]` so surface checks run after async status load.
- 2026-11-30 — R2-1 accepted (band: scout): merged `wc-e2552a8c5239-w7` (`viewer/test/background-settings-surfaces.spec.js`; 8/8 Chromium+Firefox).
