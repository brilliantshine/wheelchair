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
| 9 | Release channel uses GitHub releases (`gh release view`) as its sole source, with no local-tag fallback; release ancestry checks both directions and rejects git errors; `check` and `apply` are split so idle and preference checks run after network fetch right before spawning the runner. | Prevents installing unpublished tags or downgrading/jumping to divergent commits, and eliminates the fetch-window race between idle/settings checks and apply. | review-round-1 |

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
  - When `channel` changes, clear any cached check target from the previous channel in the hub's in-memory view (the next status read marks the cached check stale for the new channel so Settings does not display an old channel's target) and bump the `updates` revision.

### 2. Hub Update Controller, Routes & Scheduler (`viewer/app/auto-update.js`, `viewer/app/hub.js`, `viewer/app/routes.js`)

Create `viewer/app/auto-update.js` to own hub-side update state, idle detection, and machine delegation.

#### Machine client contract
- All calls from `viewer/app/auto-update.js` to the local `hub` machine use `hub.client.passThrough('hub', suffix, method, body, timeout)` (not `hub.client.call()`), so structured error bodies (`{ error, message }`) are preserved verbatim and long operations use explicit timeouts:
  - `GET /v1/update/status`: timeout `10_000` ms.
  - `POST /v1/update/check`: timeout `60_000` ms (covers git fetch + `gh release view`).
  - `POST /v1/update/apply`: timeout `15_000` ms (local checks + detached spawn only; no network I/O).

#### Revision domain
- Add `updates: 0` to `hub.settingsRevs` in `viewer/app/hub.js`. Bump `hub.bumpSettingsRevision('updates')` whenever an update check, run, preference channel change, or deferred-pending transition occurs.
- In `GET /wheelchair/api/settings/updates`, also compare the machine's persisted state timestamp (`updated_at` / `failed_at` / `last_checked_at`) against the last seen timestamp on `hub`; if it changed (for example after a detached runner wrote its terminal state), bump `updates` revision.

#### Active-turn (idle) detection
- Export `activeTurns(hub)`: reads `await hub.allThreads()`, ignores `thread.archived`, and collects:
  1. Every session `s` in `thread.sessions || []` where `s.live === true` and any of:
     - `!s.ready` or `s.status === 'starting'`
     - `!s.turn_ended` (catches both `false` and `undefined` while a ready session is processing its first prompt before its first tool step)
     - `Array.isArray(s.steps) && s.steps.some((step) => !step.ended_at)`
     - `Array.isArray(s.turns) && s.turns.some((turn) => !turn.ended_at)`
  2. Every side conversation (`aside`) in `thread.asides || []` where `Boolean(aside.turn)` OR (`aside.status === 'open' && Array.isArray(aside.pending) && aside.pending.length > 0 && !aside.failed`).
- Returns `{ busy: count > 0, count, threads: uniqueThreadSummaries }` where each summary has `{ id, title }`.
- Idle open threads whose live sessions are `ready: true`, `turn_ended: true`, with no open steps/turns and no active asides do **not** count as busy.

#### Running-version verification in status (`GET /wheelchair/api/settings/updates`)
- Loads `auto_update` preference from `settings.load(hub)`.
- Queries `GET /v1/update/status` on the `hub` machine via `passThrough` (if unreachable, returns `state: 'error'`, `error: 'Hub machine service is unreachable'`).
- Computes `activeTurns(hub)`.
- **Restart verification**: If the machine reports `state === 'succeeded'` with a `to_sha`, compare `to_sha` against BOTH `hub.codeVersion` (the running viewer's boot commit) and `machineStatus.boot_sha` (the running machine service's boot commit):
  - If both equal `to_sha`, the restart succeeded: expose `state: 'up_to_date'`, `updated_at`, `current_sha: hub.codeVersion`, `current_label`.
  - If either running service still has a different boot commit, expose `state: 'error'`, `error: 'Update installed files, but wheelchair did not restart onto the new version. Restart wheelchair manually or check auto-update.log.'` and `update_available: true` so the user can retry.
- If the persisted check's `channel` differs from the current `settings.auto_update.channel`, report `state: 'idle'`, `update_available: false`, `ahead_of_release: false`, `target_sha: null`, `target_label: null` until a fresh check runs for the new channel.
- Returns JSON:
  ```json
  {
    "enabled": true,
    "channel": "release",
    "current_sha": "<40-char hub.codeVersion>",
    "current_label": "v0.3.0",
    "state": "idle | checking | up_to_date | update_available | ahead_of_release | updating | error",
    "update_available": false,
    "ahead_of_release": false,
    "target_sha": null,
    "target_label": null,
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
     1. Run `POST /v1/update/check` on the `hub` machine with `{ channel, hub_boot_sha: hub.codeVersion }` FIRST (while network fetch happens). If `409`, relay `409`. If check ended in `state === 'error'`, bump `updates` revision and return `200` with the status payload (no restart). If `!check.update_available`, bump `updates` revision and return `200` with the status payload.
     2. Check `activeTurns(hub)` AFTER the network fetch finishes. If `busy` and `!force`, return `409` with `{ error: 'active_turns', message: 'An agent is currently mid-turn. Confirm to update anyway.', count, threads }`.
     3. Call `POST /v1/update/apply` on the `hub` machine with `{ channel, expected_target: check.target_sha, target_label: check.target_label, target_tag: check.target_tag || null }` (fast local-only safety check + detached spawn).
     4. Relay `409` refusals (`dirty_tree`, `unpushed_commits`, `worktree_checkout`, `update_in_progress`) with their `{ error, message }` after bumping `updates` revision.
     5. On `202`, clear `pending_auto_update`, bump `updates` revision, and return `202` with the updating status payload.

#### Periodic scheduler (`viewer/app/hub.js`, `viewer/app/auto-update.js`)
- In `Hub` constructor, accept `updateCheckInterval` (default `Number(process.env.WHEELCHAIR_UPDATE_CHECK_MS ?? 3_600_000)`, i.e. 60 minutes).
- In `Hub.init()`, start `this.updateTimer = setInterval(() => { if (this.closed) return; launch('updatePromise', () => autoUpdate.periodicTick(this)); }, this.updateCheckInterval)` and call `.unref()`. Clear `this.updateTimer` and await `this.updatePromise` in `Hub.close()`.
- `periodicTick(hub)`:
  1. Load `const before = (await settings.load(hub)).auto_update`. If `!before.enabled`, clear `pending_auto_update` and return.
  2. Run `POST /v1/update/check` on the `hub` machine with `{ channel: before.channel, hub_boot_sha: hub.codeVersion }`.
  3. **Re-read preferences after network fetch**: load `const after = (await settings.load(hub)).auto_update`. If `!after.enabled` or `after.channel !== before.channel`, clear `pending_auto_update` and return without applying.
  4. If `!check.update_available`, clear `pending_auto_update`, bump `updates` revision, and return.
  5. Check `activeTurns(hub)` right after the fetch:
     - If idle: clear `pending_auto_update` and call `POST /v1/update/apply` with `{ channel: after.channel, expected_target: check.target_sha, target_label: check.target_label, target_tag: check.target_tag || null }`, then bump `updates` revision.
     - If busy: set `pending_auto_update = true` and `deferred_reason = 'Waiting for active turns to finish'`, bump `updates` revision, and do not apply yet.
- **Idle follow-through**: On `Hub.init()`'s existing 60-second `waitTimer`, call `autoUpdate.flushPending(hub)`. If `pending_auto_update` is true and `activeTurns(hub)` is now idle, run `periodicTick(hub)` (which re-checks preferences, target, and idle state before applying).

### 3. Machine Service Update Endpoints & Detached Runner (`machine/service.js`, `machine/update-runner.js`, `machine/API.md`)

All `/v1/update/*` routes in `machine/service.js` require hub authentication (`await this.authorize(request, 'hub')`).

#### In-process mutex, persisted state & stale-lock recovery
- `machine/service.js` holds an in-process boolean `this.updateOpInFlight = false`. Both `POST /v1/update/check` and `POST /v1/update/apply` check `this.updateOpInFlight` synchronously on entry, set it to `true` before any `await`, and clear it in `finally`. Concurrent calls receive `409` (`{ error: 'update_in_progress', message: 'An update check or install is already in progress.' }`).
- Persisted state file: `path.join(this.stateDir, 'auto-update-state.json')` written atomically (temp file + rename).
- Runner log file: `path.join(this.stateDir, 'auto-update.log')`.
- **Stale-lock recovery**: When reading state in `GET /v1/update/status`, `POST /v1/update/check`, or `POST /v1/update/apply`, if `state === 'updating'` and `pid` is present:
  - Test liveness with `process.kill(pid, 0)` (`ESRCH` = dead, `EPERM` = alive).
  - If the runner PID is dead and `this.version === target_sha` (the machine service's own **boot** commit equals `target_sha`, never `git rev-parse HEAD`), mark `state: 'succeeded'`, `to_sha: this.version`, `updated_at: new Date().toISOString()` and persist.
  - If the runner PID is dead and `this.version !== target_sha`, mark `state: 'error'`, `error: 'Previous update stopped before services restarted on the new version. Check auto-update.log and try again.'` and persist.
- `GET /v1/update/status` always includes `boot_sha: this.version` alongside the persisted state.

#### Canonical clone guard
- Before `check` or `apply`, verify `this.root` is a canonical clone (matching `install/guard.sh`):
  - `fs.lstatSync(path.join(this.root, '.git')).isDirectory()` is true (not a linked worktree `.git` file), and `this.root` is not under `~/.local/state/wheelchair/worktrees`.
  - On violation, return `409` `{ error: 'worktree_checkout', message: 'Auto-update only runs from the canonical wheelchair checkout, not a worktree.' }`.

#### `POST /v1/update/check` `{ channel: 'main' | 'release', hub_boot_sha?: string }`
- Validate `channel` is `'main'` or `'release'` (400 otherwise).
- Reject with `409 update_in_progress` if `this.updateOpInFlight` or persisted state is `updating` with a live runner PID.
- Read running baseline `boot_sha = (typeof body.hub_boot_sha === 'string' && /^[0-9a-f]{40}$/.test(body.hub_boot_sha)) ? body.hub_boot_sha : this.version`, and git `head_sha = git -C <this.root> rev-parse HEAD`.
- Helper `isAncestor(a, b)` runs `git -C <this.root> merge-base --is-ancestor <a> <b>`:
  - Exit `0` → `true`.
  - Exit `1` → `false`.
  - Any other exit code or spawn error → throws a git error (aborts check with `state: 'error'`, never treated as `update_available`).
- Resolve target without pruning or modifying local tags:
  - **`channel === 'main'`**:
    - Run `git -C <this.root> fetch --no-tags origin main` (timeout 30s).
    - `target_sha = git -C <this.root> rev-parse FETCH_HEAD`.
    - `target_label = 'main@' + target_sha.slice(0, 7)`.
    - `update_available = (target_sha !== boot_sha || target_sha !== head_sha)` (so a failed prior install that moved `HEAD` without restarting services still offers an update to retry `install.sh`!).
    - `state = update_available ? 'update_available' : 'up_to_date'`.
  - **`channel === 'release'`**:
    - Single source of truth: run `gh release view --json tagName,isDraft,isPrerelease` in `this.root` (timeout 15s). Never fall back to local `git tag` lists.
    - If `gh` exits non-zero because no release exists (stderr matches `release not found`): `update_available = false`, `ahead_of_release = false`, `state = 'up_to_date'`, `note = 'No published releases found'`, `target_sha = null`, `target_label = null`.
    - If `gh` fails for any other reason (not installed, not logged in, network error): persist `state: 'error'`, `error: 'Could not check GitHub releases via gh: <first stderr line>'`, `last_checked_at`, and return `200` with the error state.
    - Verify `!isDraft && !isPrerelease` and `tagName` is non-empty; fetch only that tag via `git -C <this.root> fetch --no-tags origin tag <tagName>` (timeout 30s; never `--prune-tags`).
    - Resolve `target_sha = git -C <this.root> rev-list -n 1 refs/tags/<tagName>` and `target_label = tagName`, `target_tag = tagName`.
    - Compare `boot_sha` and `target_sha` using `isAncestor`:
      - If `target_sha === boot_sha && target_sha === head_sha`: `update_available = false`, `ahead_of_release = false`, `state = 'up_to_date'`.
      - Else if `target_sha === boot_sha && target_sha !== head_sha` or (`head_sha === target_sha && boot_sha !== target_sha`): `update_available = true`, `ahead_of_release = false`, `state = 'update_available'` (allows retrying a failed install).
      - Else if `isAncestor(boot_sha, target_sha)` is `true`: `update_available = true`, `ahead_of_release = false`, `state = 'update_available'`.
      - Else if `isAncestor(target_sha, boot_sha)` is `true`: `update_available = false`, `ahead_of_release = true`, `state = 'ahead_of_release'`, `note = 'Ahead of latest release (' + tagName + '). Switch to Main to pull latest commits, or wait for the next newer release.'`.
      - Else (divergent history — neither commit is an ancestor of the other): `update_available = false`, `ahead_of_release = true`, `state = 'ahead_of_release'`, `note = 'Current commit is not an ancestor of ' + tagName + '. Waiting for a newer release instead of overwriting.'`.
- Compute `current_label`: exact `v*` tag pointing at `boot_sha` (`git tag --points-at <boot_sha> 'v*'`), else `main@${boot_sha.slice(0, 7)}` if `boot_sha === head_sha` and on branch `main`, else `boot_sha.slice(0, 7)`.
- Persist updated check fields to `auto-update-state.json` and return `200`.

#### `POST /v1/update/apply` `{ channel: 'main' | 'release', expected_target: string, target_label: string, target_tag?: string | null }`
- Performs NO network I/O (uses the commit already fetched by `/v1/update/check`).
- Guarded by `this.updateOpInFlight`, canonical-clone guard, and live-PID lock check (`409` if busy).
- Validate `channel` (`'main' | 'release'`), `expected_target` (40-char hex commit present locally via `git cat-file -t <expected_target>` === `'commit'`), and `target_tag` (when `channel === 'release'`, must resolve locally to `expected_target`).
- **Safety checks before checkout**:
  1. Clean working tree: `git -C <this.root> status --porcelain --untracked-files=no` must be empty, and none of `.git/MERGE_HEAD`, `.git/REBASE_HEAD`, `.git/CHERRY_PICK_HEAD`, `.git/rebase-merge`, `.git/rebase-apply` may exist. On violation, persist `state: 'error'` and return `409` `{ error: 'dirty_tree', message: 'Local uncommitted changes in the wheelchair folder would be overwritten. Commit or stash them before updating.' }`.
  2. Unpushed local commits guard: check a helper `isPublished(ref)` (true if `git branch -r --contains <ref>` is non-empty OR `git tag --points-at <ref>` is non-empty).
     - Check `HEAD`.
     - When `channel === 'main'` and `refs/heads/main` exists (`git show-ref --verify --quiet refs/heads/main`), ALSO check `refs/heads/main`.
     - If either fails `isPublished`, persist `state: 'error'` and return `409` `{ error: 'unpushed_commits', message: 'There are local commits in the wheelchair folder that are not on origin. Push or remove them before updating.' }`.
- Record `from_branch` (`git symbolic-ref --short HEAD` if on a branch, else `null`) and `from_sha` (`git rev-parse HEAD`).
- Spawn `node <this.root>/machine/update-runner.js` detached (`detached: true`, `stdio: ['ignore', logFd, logFd]`, `env: process.env`) with args `--root <this.root> --state-file <stateFile> --channel <channel> --target-sha <expected_target> --target-label <target_label> --from-sha <from_sha>` (plus `--from-branch <from_branch>` when non-null, and `--target-tag <target_tag>` when `channel === 'release'`), and call `child.unref()`.
- Atomically persist `{ state: 'updating', pid: child.pid, started_at, channel, from_sha, target_sha: expected_target, target_label, boot_sha: this.version, error: null }` BEFORE releasing `this.updateOpInFlight`, and return `202`.

#### Detached Runner (`machine/update-runner.js`)
- Runs independently of `wheelchair-machine` and `wheelchair-viewer`, surviving `systemctl --user restart wheelchair-viewer.service wheelchair-machine.service` (`KillMode=process`, `install.sh:472`) and macOS `launchctl bootout/bootstrap` (`AbandonProcessGroup=true`, `install.sh:400`).
- Steps:
  1. Re-run the clean-tree and unpushed-commit safety checks (for `HEAD`, and `refs/heads/main` on `main` channel); abort and write `state: 'error'` on violation.
  2. Checkout target (skip checkout if `HEAD` is already at `target_sha` on the right ref):
     - `channel === 'main'`: `git -C <root> checkout -B main <target_sha>`
     - `channel === 'release'`: `git -C <root> checkout --detach <target_tag>`
  3. Run `bash <root>/install.sh` (configurable via `WHEELCHAIR_UPDATE_INSTALL_CMD` for tests) with `stdin: 'ignore'` (non-TTY so `has_terminal()` is false and no interactive prompts run).
  4. On non-zero exit from git or `install.sh`:
     - If checkout had moved `HEAD` and the tree is clean, attempt best-effort rollback (`git checkout <from_branch>` if `from_branch` was set and still at `from_sha`, else `git checkout --detach <from_sha>`) so the checkout stays aligned with the running version.
     - Atomically write `{ state: 'error', error: <plain summary>, failed_at, channel, from_sha, target_sha, target_label }` to `--state-file` and exit non-zero.
  5. On exit 0:
     - Atomically write `{ state: 'succeeded', updated_at, last_checked_at: updated_at, channel, from_sha, to_sha: target_sha, target_label, current_sha: target_sha, current_label: target_label, update_available: false, ahead_of_release: false, error: null }` to `--state-file` and exit 0.

### 4. Settings Page UI (`viewer/pages/settings.js`, `viewer/pages/settings.css`)

- Add a 9th category to `CATEGORIES` in `viewer/pages/settings.js`:
  `{ key: 'updates', title: 'Updates', line: 'Auto-update, release channel and manual updates', lede: 'Keep wheelchair up to date on the hub machine.', note: true, blocks: ['updates'] }`
- Wire the `updates` revision domain into `pollRevision` so changes to `updates` revision refresh the `updates` block automatically. Also fetch `GET /wheelchair/api/settings/updates` whenever the `updates` category opens or the window regains visibility while on `updates` (so a missed terminal write from the detached runner is always picked up).
- Render the `updates` block following the agreed mockups (`mockup-updates-mobile.html` and `mockup-updates-desktop.html`):
  - **Update settings** box:
    - **Auto-update** switch (`role="switch"`, `aria-checked`) calling `PUT /wheelchair/api/settings/preferences` with `{ auto_update: { enabled } }`.
    - **Update channel** segmented radiogroup (`Main (latest changes)` / `Releases only`) calling `PUT /wheelchair/api/settings/preferences` with `{ auto_update: { channel } }`.
  - **Update status** box:
    - Status indicator dot + headline (`Up to date · <label>`, `Update available: <label>`, `Ahead of latest release (<label>)`, `Updating to <label>…`, `Restarting wheelchair…`, `Update failed`) and subtitle (`Current version: … · Last checked …`, plus `note` when present, plus `Waiting for active turns to finish` when `pending_auto_update` is true).
    - Inline error alert box when `state === 'error'` showing the plain-language reason.
    - Inline mid-turn warning banner when **Update now** returns `409 active_turns`, showing how many agents are mid-turn with **Update anyway** (`POST /wheelchair/api/settings/updates/run` with `{ force: true }`) and **Cancel** buttons.
    - Actions row: primary **Update now** button (disabled while checking, updating, or when `ahead_of_release` is true with no update available) and secondary **Check now** button (disabled while checking or updating).
  - **Restart reconnect handling**: while `state === 'updating'`, poll `GET /wheelchair/api/settings/updates` every 3 seconds. If fetch fails with a network error (hub restarting), show `"Restarting wheelchair…"` without treating it as an error; once the hub answers again with a new `updates_revision` boot id or `state !== 'updating'`, reload the page (when the boot id changed) or repaint the final status.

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

**Lanes:** pending start.

**Changed since Round 1:**
- Spec §2: Specified `hub.client.passThrough` with explicit timeouts; expanded `activeTurns` to cover `!s.turn_ended`, open `s.turns`, and active/pending `thread.asides`; split `/run` and `periodicTick` into check-first (network) then idle + preference re-check then local-only apply; added boot-commit verification (`hub.codeVersion` and `machine.boot_sha`) for `succeeded` state; added persisted-timestamp revision bump.
- Spec §3: Added in-process `updateOpInFlight` mutex; fixed stale-lock recovery to compare against `this.version` (boot commit) instead of Git HEAD; switched `release` channel to `gh release view` with no tag fallback; replaced `--prune-tags` with `--no-tags` targeted fetches; added explicit bidirectional `isAncestor` exit-code handling; extended unpushed-commit guard to check `refs/heads/main`; added best-effort git rollback on `install.sh` failure.
- Spec §4 & Validation Commands: Added visibility/open refresh, disabled Update now on `ahead_of_release` with clear note, and updated Playwright command to `npm --prefix viewer run test:browser -- app-updates.spec.js`.
- Accepted Risks: Added brief `install.sh` execution window after idle check.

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
- 2026-11-30: Triaged Round 1 (17 findings, all upheld and resolved in Spec). Starting Review Round 2.
