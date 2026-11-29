---
slug: remove-project
status: ready-for-review
created: 2026-11-29
---

# Remove a project from Wheelchair

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Place the "Remove from Wheelchair" control at the bottom of the selected project's Settings tab rather than in the sidebar or Work tab. | Keeps a destructive action out of the main navigation and avoids accidental taps on phones, matching how settings are organized on the Projects page. | defaulted |
| D2 | Scope project disconnection to `(machine, normalized path)` rather than path alone. | Two machines can have repositories at the same folder path; disconnecting one must not hide the other. | defaulted |
| D3 | Removing a project automatically stops any running sessions and project lead and archives all active (unarchived) ordinary threads for that `(machine, normalized path)`, after showing the active thread and running-session counts in the confirmation prompt. | One-step disconnect without tedious manual archiving, while making the impact explicit before confirming. | user |
| D4 | Keep disconnected projects hidden from Projects and New Thread by recording `(machine, normalized path)` in hub settings; reconnect only when the user explicitly adds the folder path again in New Thread or Saved directories (no separate Disconnected projects list in Settings). | Keeps Settings uncluttered while ensuring folder scans and past threads do not make a removed project reappear. | user |
| D5 | Keep archived thread history, project lead history, verification defaults, project-scoped templates and lessons, and machine-local tool keys dormant on disconnect rather than deleting them; remove only the matching `saved_dirs` entry and remove the path from `projects.json` when no other connected machine uses it. | Non-destructive, avoids affecting same-path projects on other machines, and restores settings cleanly if reconnected later. | user |
| D6 | Agreed the three Projects → Settings remove-project mockups (`mockup-settings-desktop.html`, `mockup-confirm-desktop.html`, `mockup-confirm-phone.html`). | Matches existing Projects Settings layout, clearly warns about active threads and untouched disk files, and fits phone screens without overflow. | user |
| D7 | Leave `projects.json` untouched on disconnect (superseding the `projects.json` removal part of D5). | Neither Projects nor New Thread reads `projects.json`; removing the path there caused dormant project-scoped templates to show as "missing" in Settings and introduced a two-file write window. | review-round-1 |
| D8 | Reconnect a disconnected project exclusively through `POST /settings/saved-dirs` (`addSavedDir`, which backs both New Thread's "Add folder" form and Settings → Saved directories), and reject `createThread` on a disconnected project with `409`. | Prevents assistant, project-lead, or stale New Thread tabs from silently reconnecting a disconnected project without the user explicitly adding its folder again. | review-round-1 |

## Spec

### Mockups

- `docs/plans/remove-project/artifacts/mockup-settings-desktop.html` — Projects → Settings tab showing the bottom "Remove project" section — 1280×800
- `docs/plans/remove-project/artifacts/mockup-confirm-desktop.html` — Projects → Settings tab with the inline confirmation open (active threads + running agent warning, files-on-disk reassurance, Cancel and Remove buttons) — 1280×800
- `docs/plans/remove-project/artifacts/mockup-confirm-phone.html` — Inline confirmation on a phone screen with ≥44 px touch targets and no horizontal overflow — 390×844

### 1. Project identity and canonicalization

- A project identity for disconnection is the pair `(machine, path)`:
  - `path` is normalized with `normalizeProjectPath(path)` (`viewer/app/state.js:48-50`, stripping trailing slashes while preserving `'/'`).
  - `machine` is canonicalized on the hub against `hub.state.machines()`: resolve `machine` via `hub.state.resolveMachine(machines, machine)` and compare against `hub.state.resolveMachine(machines, 'hub')`. If `machine === 'hub'` or it resolves to the same machine entry as `'hub'`, canonicalize it to `'hub'`. Otherwise, if resolved, use its canonical registry key (`entry.name` or matching key in `machines`); if not found in `machines` (for example, an already-removed machine), keep `machine.trim()`.
- Provide a shared helper (e.g., `canonicalMachine(hub, machine, machines)` and `isDisconnected(settingsValue, machine, path)`) used consistently across routes, threads, and project-lead checks.

### 2. Persistence (`settings.json`)

- **Settings (`viewer/app/settings.js`):**
  - Add `disconnected_projects: []` to `defaults()`.
  - Each entry is `{ machine: string, path: string }`.
  - On load (`normalize` in `viewer/app/settings.js`), coerce `disconnected_projects` to an array of valid `{ machine, path }` objects (trimming non-empty `machine`, normalizing non-empty `path` with `normalizeProjectPath`, deduplicating by `[machine, path]`, dropping malformed entries).
  - Include `disconnected_projects` in `publicSettings` (`GET /settings`) so the Projects page can filter its catalog immediately and react to removals across tabs via the existing `settings_revision` poller.
- `projects.json` is left untouched on disconnect (D7).

### 3. Disconnecting a project (`POST /projects/remove`)

- **Route (`viewer/app/routes.js`, documented in `viewer/app/API.md`):**
  - `POST /projects/remove` with JSON body `{ machine, path, expected_active_threads }`.
  - Validate `path`: must be a non-empty string (`400 'path is required'`). Normalize with `normalizeProjectPath(path.trim())`.
  - Validate `machine`: default to `'hub'` if omitted/empty; if provided, must be a string (`400 'machine must be a string'`). Canonicalize per Section 1.
  - Validate `expected_active_threads`: if provided, must be a non-negative integer (`400 'expected_active_threads must be a non-negative integer'`).
- **Per-project removal lock (`hub.removingProjects`):**
  - Maintain an in-memory `Set` `hub.removingProjects` keyed by `JSON.stringify([canonicalMachine, normalizedPath])`.
  - If the key is already in `hub.removingProjects`, reject with `409 'This project is already being removed'`.
  - Add the key before inspecting active threads and remove it in a `finally` block.
  - While the key is in `hub.removingProjects`, `createThread`, `projectLead.ensure`, and `projectLead.guard` reject operations for that `(canonicalMachine, normalizedPath)` with `409 'This project is being removed'`.
- **Freshness check:**
  - Collect all active ordinary threads from `await hub.allThreads()` where `!special(thread) && !thread.archived` and `(canonicalMachine(thread.machine), normalizeProjectPath(thread.project))` matches the target.
  - If `expected_active_threads` was provided and `activeThreads.length !== expected_active_threads`:
    - Count `live_sessions` across those active threads plus any matching `project_lead` thread.
    - Return `409` with `{ error: 'Active threads changed while you were confirming; review the updated count and try again.', active_threads: activeThreads.length, live_sessions }` without stopping or archiving anything.
- **Step 1 — Stop the project lead (if any):**
  - Find any `thread.project_lead` thread whose `(canonicalMachine, normalizeProjectPath(thread.project))` matches the target.
  - If found and it has any live session, stop it inside `hub.withThread(lead.id, ...)` using `projectLead.stop` (export `stop` from `viewer/app/project-lead.js`), which marks `thread.stop_pending = true` if the machine cannot be reached or the stop is pending.
  - Update `projectLead.machineSeen` (`viewer/app/project-lead.js:137-158`) so a `stop_pending` project lead is retried on machine contact when `!await isOn(hub)` **or** its `(canonicalMachine, normalizeProjectPath(thread.project))` is in `settings.disconnected_projects`.
  - Update `projectLead.guard(hub, thread)` (`viewer/app/project-lead.js:160`) and `projectLead.ensure` to reject disconnected projects (`409 'this project is disconnected'` in `guard`; `404 'no such project'` in `ensure`) and in-flight removals (`409 'This project is being removed'`), so a stopped lead cannot be restarted from an open thread page after removal.
  - Clear `thread.stop_pending` in `projectLead.ensure` and `projectLead.message` once the project is connected again and `guard` passes.
- **Step 2 — Stop and archive all active ordinary threads for `(machine, path)`:**
  - For each matching active ordinary thread, call `await hub.archive(thread.id)` (standard Wheelchair archive: stops live sessions, closes open asides, saves any uncommitted thread work as `WIP: archived` on the thread's `wc/<thread-id>` branch, and removes Wheelchair's linked thread worktrees—leaving the user's own project checkout and working files untouched).
  - Inspect each result:
    - If `hub.archive` throws (for example `409 'Retry the unfinished import first'`, or machine unreachable `502`/network error), record `{ id, title: thread.title || thread.id, reason: error.message, status: error.status || 502 }` in `failed`.
    - Otherwise re-read the thread (`await hub.threadSnapshot(thread.id)`); if `!current.archived` (for example `result.pending === true`, rebase in progress, or `uploads_removed === false`), record `{ id, title: thread.title || thread.id, reason }` in `failed` with a clear plain-language reason (`'waiting for a session to stop'`, `'rebase in progress'`, or `'could not remove uploads'`).
    - Otherwise increment `archived`.
  - If `failed.length > 0`:
    - Do **not** add the project to `disconnected_projects` and do **not** remove it from `saved_dirs` (so the user still sees the project and its remaining active thread(s) to fix or retry).
    - Return HTTP `502` if every failure was due to machine unreachability, otherwise HTTP `409`, with JSON body `{ error: "<plain-language summary naming why removal could not finish>", archived, failed }`.
- **Step 3 — Record disconnection and clean up `saved_dirs`:**
  - Only when `failed.length === 0` (including when there were 0 active threads, even if the machine is currently offline):
    - In one atomic `settings.update(hub, ...)`:
      - Remove every `saved_dirs` entry matching `(canonicalMachine, normalizedPath)` (comparing canonical machine and `normalizeProjectPath(entry.path)`).
      - Append `{ machine: canonicalMachine, path: normalizedPath }` to `disconnected_projects` if not already present (idempotent).
  - Return HTTP `200` with `{ ok: true, machine: canonicalMachine, path: normalizedPath, archived }`.

### 4. Filtering disconnected projects

- **New Thread / discovery (`GET /new-thread` in `viewer/app/routes.js:197-224`):**
  - Compute the canonical machine name for the requested `machine` (Section 1).
  - Build a Set of disconnected normalized paths for that canonical machine from `value.disconnected_projects`.
  - Filter `result.found` (by `normalizeProjectPath(item.path)`) and `result.previous` (by `normalizeProjectPath(p)`) to omit any path in that Set.
- **Projects page catalog (`viewer/pages/projects.js:105-165`):**
  - Build a `disconnected` Set of `keyOf(canon(d.machine), d.path)` from `settings?.disconnected_projects || []`.
  - In `buildCatalog()`, `touch(machine, rawPath)` ignores any entry whose key is in `disconnected`.
  - If `selection` is non-null and its key is in `disconnected` (for example, disconnected in another browser tab and observed on a settings poll), clear `selection = null`, set `tab = 'work'`, unmount any mounted `project-tools`, call `syncUrl()`, and do not re-add it to `entries`.
  - Archived threads for a disconnected project remain in `threads` (for the Threads page's Archived section per D5), but `buildCatalog()` skips them because their key is in `disconnected`.

### 5. Reconnecting a disconnected project

- **Via `POST /settings/saved-dirs` (`addSavedDir` in `viewer/app/routes.js:234-250`):**
  - Used by both the New Thread screen's "Add folder" flow (`viewer/pages/new.js:181`) and Settings → Saved directories.
  - After `checkProject` succeeds, inside the existing `settings.update(hub, ...)`, remove any entry in `current.disconnected_projects` matching `(canonicalMachine, normalizeProjectPath(checked.path))`.
- **Refusing `createThread` while disconnected (`viewer/app/threads.js:63-88`):**
  - After `checkProject` resolves the normalized path, check `hub.removingProjects` (`409 'This project is being removed'`) and `settings.disconnected_projects` (`409 'This project is disconnected; add its folder again to reconnect it'`) before saving the thread.
  - This ensures assistant actions, project leads, and stale New Thread tabs cannot silently reconnect a disconnected project without the user explicitly re-adding the folder (D8).

### 6. Dormant data and non-goals

- Disconnecting a project does **not** delete or modify:
  - The user's project folder, checkout, working files, or `.mcp.json` on disk. (Archiving active threads uses Wheelchair's standard archive, which saves uncommitted thread work as `WIP: archived` on each active thread's `wc/<thread-id>` branch and removes Wheelchair's own linked thread worktrees.)
  - Archived thread transcripts or records.
  - Project lead thread records (only live sessions are stopped).
  - `projects.json`, `project_verification`, project-scoped templates, project-scoped lessons, or machine-local tool keys.
- No "Disconnected projects" list is added to the global Settings page (D4).

### 7. Projects page UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css` / `settings.css`)

- **Remove section in `#panel-settings`:**
  - Placed below `#project-tools`, matching `mockup-settings-desktop.html`: heading "Remove project", plain-language explanation that disconnecting removes the project from Wheelchair without deleting the project folder or working files on disk, and a danger-styled "Remove from Wheelchair" button.
- **Inline confirmation state:**
  - Clicking "Remove from Wheelchair" opens the inline confirmation panel matching `mockup-confirm-desktop.html` and `mockup-confirm-phone.html` (≥44 px touch targets, no horizontal overflow at 390 px width).
  - Note on copy refinement over the mockups: state accurately that your project folder and files on disk are not deleted (and when `activeThreads > 0`, that archiving saves any uncommitted thread work to the thread branch and removes Wheelchair's thread worktrees).
  - The confirmation dynamically computes counts for the currently selected `(selection.machine, selection.path)` from the loaded `threads` list:
    - `activeThreads`: count of ordinary threads (`!t.archived && !t.assistant && !t.project_lead`) matching the selected project.
    - `liveSessions`: count of sessions with `s.live === true` across those active threads plus any matching `t.project_lead` thread.
  - Copy reflects the actual counts:
    - When `activeThreads > 0`: states how many active threads will be stopped and archived (and, if `liveSessions > 0`, how many running agents will be stopped).
    - When `activeThreads === 0`: states there are no active threads (and mentions stopping the project lead if it has a live session).
    - Always reassures the user that their project folder and working files on disk are not deleted and that the project can be reconnected later by adding its folder path again.
  - Buttons: **Cancel** (closes inline confirmation) and **Remove project** (danger button).
- **In-flight and result handling:**
  - Sends `POST /projects/remove` with `{ machine: selection.machine, path: selection.path, expected_active_threads: activeThreads }`.
  - While the request is in flight: set `busy = true` (preventing project switching in sidebar/picker, matching `project-tools` busy behavior), disable the confirmation buttons, and show "Removing…" on the confirm button.
  - On `200 OK`:
    - Update local `settings.disconnected_projects` and `settings.saved_dirs` immediately, prune the removed path from local `discovery` cache for that machine, clear `selection = null`, reset confirmation state, set `busy = false`, call `syncUrl()`, `refreshView()`, and trigger background refreshes of `loadSettings()`, `loadThreads()`, and `loadFeatures()`.
  - On error (`409`, `502`, network failure):
    - Keep the project selected and confirmation open, set `busy = false`, re-enable buttons, and show the server's `error` message inline inside the Remove section (`role="alert"`), plus trigger `loadThreads()` / `loadFeatures()` so updated active-thread counts (including on a freshness `409` or partial-archive `409`) are reflected immediately.
  - Switching projects or tabs resets the inline confirmation state and clears any previous remove error.

### 8. Validation commands

- Add `test/app-remove-project.spec.js` to `viewer/test/firefox-specs.js` (per `CONTRIBUTING.md:94`, because it checks phone-viewport horizontal overflow and layout).
- Unit & API tests:
  ```bash
  node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js
  ```
- Browser Playwright tests (desktop + 390×844 phone viewport, Chromium + Firefox via `viewer/playwright.config.js`):
  ```bash
  npm --prefix viewer run test:browser -- test/app-remove-project.spec.js test/app-views.spec.js test/app-new-thread.spec.js test/app-project-tools.spec.js
  ```
- Note: Whole-suite verification (`bash test-support/full-run.sh`) is run by the pusher per root `AGENTS.md` ("Test picker and full run").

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
| intent | major | Archiving via `hub.archive` commits `WIP: archived` on thread branches and removes linked worktrees, contradicting IDEA constraint and §6/§7/mockup copy | upheld | Clarified IDEA.md Constraints, Spec §3, §6, and §7 confirmation copy to distinguish user's project folder/files (untouched) from Wheelchair's standard archive of linked thread worktrees and `wc/<thread-id>` branches |
| intent | minor | §5 `createThread` reconnect hook is unreachable from New Thread UI (which uses `addSavedDir`) and lets non-UI callers reconnect implicitly | upheld | Removed `createThread` reconnect hook; reconnecting is exclusively via `addSavedDir` (`POST /settings/saved-dirs`), and `createThread` rejects disconnected projects with `409` (D8) |
| intent | minor | §3 Step 1 broadens `projectLead.machineSeen` retry to all leads without active threads instead of only disconnected projects | upheld | Scoped `projectLead.machineSeen` retry to `!isOn(hub)` OR `(machine, path)` in `disconnected_projects` |
| intent | minor | Removing path from `projects.json` does nothing for Projects/New Thread and makes dormant templates show as "missing" in Settings | upheld | Dropped `State.removeProject` and left `projects.json` untouched on disconnect (D7) |
| mechanics | blocking | `hub.archive` commits dirty linked worktrees and removes them (and verifier checkouts), contradicting §6/§7 disk guarantee | upheld | Resolved with intent #1: clarified IDEA.md Constraints and Spec §3, §6, §7 |
| mechanics | major | Race between snapping active threads to archive and writing `disconnected_projects` lets a thread created mid-removal survive in a hidden project | upheld | Added `hub.removingProjects` per-project lock checked by `POST /projects/remove`, `createThread`, `projectLead.ensure`, and `projectLead.guard` (§3) |
| mechanics | major | Confirmation counts come from last browser poll; a thread started after the poll could be archived unseen | upheld | Added `expected_active_threads` freshness check to `POST /projects/remove` returning `409` with updated counts when changed (§3, §7) |
| mechanics | major | Project lead can be restarted from its existing thread page after removal because `projectLead.guard` only checks `isOn(hub)` | upheld | Updated `projectLead.guard` and `projectLead.ensure` to reject disconnected projects and in-flight removals (§3) |
| mechanics | major | Clearing `disconnected_projects` in `createThread` lets assistant/project-lead/stale New Thread tab reconnect implicitly | upheld | Resolved with intent #2 (D8) |
| mechanics | major | Crash between `settings.json` write and `projects.json` write leaves state out of sync with no recovery | upheld | Resolved with intent #4 (D7): single atomic `settings.update` write only |
| mechanics | major | `npx --prefix viewer playwright test` runs from repo root and misses `viewer/playwright.config.js` | upheld | Switched §8 browser command to `npm --prefix viewer run test:browser -- ...` |
| mechanics | minor | Phone overflow spec must be added to `viewer/test/firefox-specs.js` per `CONTRIBUTING.md:94` | upheld | Added `viewer/test/firefox-specs.js` requirement to §8 |

### Round 2 — 2026-11-29

**Lanes:** *(pending)*

**Changed since Round 1:**
- Clarified IDEA.md Constraints and Spec §3, §6, §7 regarding Wheelchair's standard archive (`WIP: archived` on `wc/<thread-id>` branches + removing linked thread worktrees vs. user's project folder/files untouched).
- Dropped `State.removeProject` / `projects.json` modification (D7); disconnection is now a single atomic `settings.update` write.
- Removed `createThread` reconnect hook and added `409` refusal in `createThread` for disconnected or removing projects; reconnecting is exclusively via `POST /settings/saved-dirs` (D8).
- Added `hub.removingProjects` per-project lock and `expected_active_threads` freshness check to `POST /projects/remove` (§3, §7).
- Updated `projectLead.guard`, `projectLead.ensure`, and `projectLead.machineSeen` to block/retry disconnected projects (§3).
- Fixed §8 Playwright command (`npm --prefix viewer run test:browser -- ...`) and added `viewer/test/firefox-specs.js` requirement.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-29: IDEA.md confirmed (`mode: thorough`). Checked `session leads`: no overlapping threads. Started designer for Projects Settings remove control and confirmation flow.
- 2026-11-29: Logged D3–D6, stopped designer, re-checked `session leads` (no overlaps), finalized Spec, set `status: ready-for-review`.
- 2026-11-29: Triaged Round 1 (12 findings, all upheld); updated IDEA.md Constraints and PLAN.md (D7, D8, Spec §1–§8), starting Round 2.
