---
slug: remove-project
status: verifying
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

```mermaid
flowchart TD
  A["User confirms Remove in Projects Settings"] --> B{"Active threads or agents changed?"}
  B -- yes --> C["Return 409 and refresh counts in UI"]
  B -- no --> D["Lock project and stop any live project leads"]
  D --> E["Stop and archive each active thread"]
  E --> F{"Every active thread archived?"}
  F -- no --> G["Keep project listed and show error to fix or retry"]
  F -- yes --> H["Save disconnected entry and remove saved folder"]
  H --> I["Hide project from Projects, New Thread, and Needs you"]
  I --> J["User adds folder path again later"]
  J --> K["Clear disconnected entry and restore dormant settings"]
```

### Mockups

- `docs/plans/remove-project/artifacts/mockup-settings-desktop.html` — Projects → Settings tab showing the bottom "Remove project" section — 1280×800
- `docs/plans/remove-project/artifacts/mockup-confirm-desktop.html` — Projects → Settings tab with the inline confirmation open (active threads + running agent warning, files-on-disk reassurance, Cancel and Remove buttons) — 1280×800
- `docs/plans/remove-project/artifacts/mockup-confirm-phone.html` — Inline confirmation on a phone screen with ≥44 px touch targets and no horizontal overflow — 390×844

### 1. Project identity and canonicalization

- A project identity for disconnection is the pair `(machine, path)`:
  - `path` is normalized with `normalizeProjectPath(path)` (`viewer/app/state.js:48-50`, stripping trailing slashes while preserving `'/'`).
  - `machine` is canonicalized on the hub against `hub.state.machines()`: resolve `machine` via `hub.state.resolveMachine(machines, machine)` and compare against `hub.state.resolveMachine(machines, 'hub')`. If `machine === 'hub'` or it resolves to the same machine entry as `'hub'`, canonicalize it to `'hub'`. Otherwise, if resolved, use its canonical registry key (`entry.name` or matching key in `machines`); if not found in `machines` (for example, an already-removed machine), keep `machine.trim()`.
- Provide shared helpers (`canonicalMachine(hub, machine, machines)`, `projectKey(machine, path)`, and `isDisconnected(settingsValue, machine, path)`) used consistently across routes, threads, handoffs, and project-lead checks.

### 2. Persistence (`settings.json`)

- **Settings (`viewer/app/settings.js`):**
  - Add `disconnected_projects: []` to `defaults()`.
  - Each entry is `{ machine: string, path: string }`.
  - On load (`normalize` in `viewer/app/settings.js`), coerce `disconnected_projects` to an array of valid `{ machine, path }` objects (trimming non-empty `machine`, normalizing non-empty `path` with `normalizeProjectPath`, deduplicating by `[machine, path]`, dropping malformed entries).
  - Include `disconnected_projects` in `publicSettings` (`GET /settings`) so the Projects page can filter its catalog immediately and react to removals across tabs via the existing `settings_revision` poller.
- `projects.json` is left untouched on disconnect (D7).

### 3. Disconnecting a project (`POST /projects/remove`)

- **Route (`viewer/app/routes.js`, documented in `viewer/app/API.md`):**
  - `POST /projects/remove` with JSON body `{ machine, path, expected_active_thread_ids, expected_live_sessions }`.
  - Validate `path`: must be a non-empty string (`400 'path is required'`). Normalize with `normalizeProjectPath(path.trim())`.
  - Validate `machine`: default to `'hub'` if omitted/empty; if provided, must be a string (`400 'machine must be a string'`). Canonicalize per Section 1.
  - Validate `expected_active_thread_ids` (if provided): must be an array of strings (`400 'expected_active_thread_ids must be an array of thread ids'`).
  - Validate `expected_live_sessions` (if provided): must be a non-negative integer (`400 'expected_live_sessions must be a non-negative integer'`).
- **Per-project gate and serialization (`hub.withProject` + `hub.removingProjects`):**
  - Add a lightweight per-project promise queue `hub.withProject(key, fn)` (same pattern as `hub.withThread` in `viewer/app/hub.js:158`) and an in-memory `Set` `hub.removingProjects` keyed by `projectKey(canonicalMachine, normalizedPath)`.
  - `POST /projects/remove` acquires `hub.withProject(key, ...)` to check and add `key` to `hub.removingProjects` (if already present, reject `409 'This project is already being removed'`), and removes `key` in a `finally` block.
  - Every thread-admission path (`createThread`, `createStub`, `handoff-import.js` import, and `handoff-ops.js` Undo) runs its admission check + thread persistence (or un-archive mutation) inside `hub.withProject(key, ...)`, rejecting with `409 'This project is being removed'` if `hub.removingProjects.has(key)` and `409 'This project is disconnected; add its folder again to reconnect it'` if `isDisconnected(settingsValue, canonicalMachine, normalizedPath)`.
  - `restartLead` (`viewer/app/threads.js:145`) and `startSession` (`viewer/app/sessions.js`) also check `hub.removingProjects` and `isDisconnected` for the thread's `(canonicalMachine, normalizeProjectPath(thread.project))` before starting a session, rejecting with `409 'This project is being removed'` or `409 'This project is disconnected; add its folder again to reconnect it'` so a stale thread tab cannot restart an archived thread after removal.
- **Freshness check:**
  - After `key` is added to `hub.removingProjects`, collect all active ordinary threads from `await hub.allThreads()` where `!special(thread) && !thread.archived` and `(canonicalMachine(thread.machine), normalizeProjectPath(thread.project))` matches the target.
  - Count `live_sessions` across those active ordinary threads, plus any matching `project_lead` threads **only when** `projectLead.isOn(hub)` is true (matching `visible()` in `viewer/app/assistant.js`, so hidden `stop_pending` leads when Project leads are off never cause a count mismatch with the browser).
  - If `expected_active_thread_ids` was provided and the sorted set of active thread IDs differs, OR if `expected_live_sessions` was provided and `live_sessions !== expected_live_sessions`:
    - Return `409` with `{ error: 'Active threads or running agents changed while you were confirming; review the updated count and try again.', active_threads: activeThreads.length, active_thread_ids: activeThreads.map(t => t.id).sort(), live_sessions }` without stopping or archiving anything.
- **Step 1 — Stop matching project leads (if any):**
  - For every `thread.project_lead` thread whose `(canonicalMachine, normalizeProjectPath(thread.project))` matches the target, acquire `hub.withThread(lead.id, ...)`, re-read `const current = await hub.thread(lead.id)`, and if `current.sessions.some((s) => s.live)`, call `await projectLead.stop(hub, current)` (export `stop` from `viewer/app/project-lead.js`), which marks `current.stop_pending = true` if the machine cannot be reached or the stop is pending. (Acquiring the thread lock before checking `live` serializes with any in-progress lead start.)
  - Update `projectLead.machineSeen` (`viewer/app/project-lead.js:137-158`) so a `stop_pending` project lead is retried on machine contact when `!await isOn(hub)` **or** its `(canonicalMachine, normalizeProjectPath(thread.project))` is in `settings.disconnected_projects`.
  - Update `projectLead.change(hub, true)` (`viewer/app/project-lead.js:125-134`) so turning Project leads back on does **not** clear `stop_pending` on a lead whose project is in `settings.disconnected_projects`.
  - Update `projectLead.guard(hub, thread)` (`viewer/app/project-lead.js:160`) and `projectLead.ensure` to reject disconnected projects (`409 'this project is disconnected'` in `guard`; `404 'no such project'` in `ensure`) and in-flight removals (`409 'This project is being removed'`), so a stopped lead cannot be restarted from an open thread page after removal.
  - Clear `thread.stop_pending` in `projectLead.ensure` and `projectLead.message` only after `guard` passes (once the project is connected again).
- **Step 2 — Stop and archive all active ordinary threads for `(machine, path)`:**
  - For each matching active ordinary thread, call `await hub.archive(thread.id)` (standard Wheelchair archive: stops live sessions, closes open asides, saves any uncommitted thread work as `WIP: archived` on their respective thread/worker branches, and removes Wheelchair's linked thread worktrees—leaving the user's own project checkout and working files untouched).
  - Inspect each result:
    - If `hub.archive` throws (for example `409 'Retry the unfinished import first'`, or machine unreachable `502`/network error), record `{ id, title: thread.title || thread.id, reason: error.message, status: error.status || 502 }` in `failed`.
    - Otherwise re-read the thread (`await hub.threadSnapshot(thread.id)`); if `!current.archived` (for example `result.pending === true`, rebase in progress, or `uploads_removed === false`), record `{ id, title: thread.title || thread.id, reason }` in `failed` with a clear plain-language reason (`'waiting for a session to stop'`, `'rebase in progress'`, or `'could not remove uploads'`).
    - Otherwise increment `archived`.
  - If `failed.length > 0`:
    - Do **not** add the project to `disconnected_projects` and do **not** remove it from `saved_dirs` (so the user still sees the project and its remaining active thread(s) to fix or retry).
    - Requiring the machine to be reachable when active threads exist is intentional so running sessions and worktrees are not silently orphaned; when every failure is due to machine unreachability, return HTTP `502` with a plain-language message stating that the machine must be reachable to archive active threads before disconnecting. Otherwise return HTTP `409`. Body: `{ error, archived, failed }`.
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
- **Visible project leads (`visible` in `viewer/app/assistant.js`):**
  - Also exclude `thread.project_lead` threads whose `(canonicalMachine, normalizeProjectPath(thread.project))` is in `settings.disconnected_projects`, so unanswered cards on disconnected project leads do not appear in "Needs you" or navigation badge counts.
- **Projects page catalog (`viewer/pages/projects.js:105-165`):**
  - Build a `disconnected` Set of `keyOf(canon(d.machine), d.path)` from `settings?.disconnected_projects || []`.
  - In `buildCatalog()`, `touch(machine, rawPath)` ignores any entry whose key is in `disconnected`.
  - If `selection` is non-null and its key is in `disconnected` (for example, disconnected in another browser tab and observed on a settings poll), clear `selection = null`, set `tab = 'work'`, unmount any mounted `project-tools`, call `syncUrl()`, and do not re-add it to `entries`.
  - Archived threads for a disconnected project remain in `threads` (for the Threads page's Archived section per D5), but `buildCatalog()` skips them because their key is in `disconnected`.

### 5. Reconnecting a disconnected project

- **Via `POST /settings/saved-dirs` (`addSavedDir` in `viewer/app/routes.js:234-250`):**
  - Used by both the New Thread screen's "Add folder" flow (`viewer/pages/new.js:181`) and Settings → Saved directories.
  - After `checkProject` succeeds, inside the existing `settings.update(hub, ...)`, remove any entry in `current.disconnected_projects` matching `(canonicalMachine, normalizeProjectPath(checked.path))`.
- **Refusing admission and session starts while disconnected or removing:**
  - `createThread`, `createStub`, `handoff-import.js` import, `handoff-ops.js` Undo, `restartLead`, and `startSession` all enforce the Section 3 disconnected/removing gate so no assistant action, project lead, agent stub, stale tab, or handoff operation can silently reconnect or start a live agent in a disconnected project without the user explicitly re-adding its folder (D8).

### 6. Dormant data and non-goals

- Disconnecting a project does **not** delete or modify:
  - The user's project folder, checkout, working files, or `.mcp.json` on disk. (Archiving active threads uses Wheelchair's standard archive, which saves uncommitted thread work as `WIP: archived` on their respective thread/worker branches and removes Wheelchair's own linked thread worktrees.)
  - Archived thread transcripts or records.
  - Project lead thread records (only live sessions are stopped).
  - `projects.json`, `project_verification`, project-scoped templates, project-scoped lessons, or machine-local tool keys. (For a saved folder that never had a thread, Settings' existing "project no longer listed" label on dormant templates scoped to it is expected until the folder is reconnected.)
- No "Disconnected projects" list is added to the global Settings page (D4).

### 7. Projects page UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css` / `settings.css`)

- **Remove section in `#panel-settings`:**
  - Placed below `#project-tools`, matching `mockup-settings-desktop.html`: heading "Remove project", plain-language explanation that disconnecting removes the project from Wheelchair without deleting the project folder or working files on disk, and a danger-styled "Remove from Wheelchair" button.
- **Inline confirmation state:**
  - Clicking "Remove from Wheelchair" opens the inline confirmation panel matching `mockup-confirm-desktop.html` and `mockup-confirm-phone.html` (≥44 px touch targets, no horizontal overflow at 390 px width).
  - Note on copy refinement over the mockups: state accurately that your project folder and files on disk are not deleted (and when `activeThreadIds.length > 0`, that archiving saves any uncommitted thread work to its branch and removes Wheelchair's thread worktrees).
  - The confirmation dynamically computes from the loaded `threads` list for the currently selected `(selection.machine, selection.path)`:
    - `activeThreadIds`: sorted IDs of ordinary threads (`!t.archived && !t.assistant && !t.project_lead`) matching the selected project.
    - `liveSessions`: count of sessions with `s.live === true` across those active threads plus any matching visible `t.project_lead` thread.
  - Copy reflects the actual counts:
    - When `activeThreadIds.length > 0`: states how many active threads will be stopped and archived (and, if `liveSessions > 0`, how many running agents will be stopped).
    - When `activeThreadIds.length === 0`: states there are no active threads (and mentions stopping the project lead if it has a live session).
    - Always reassures the user that their project folder and working files on disk are not deleted and that the project can be reconnected later by adding its folder path again.
  - Buttons: **Cancel** (closes inline confirmation) and **Remove project** (danger button).
- **In-flight and result handling:**
  - Sends `POST /projects/remove` with `{ machine: selection.machine, path: selection.path, expected_active_thread_ids: activeThreadIds, expected_live_sessions: liveSessions }`.
  - While the request is in flight: set `busy = true` (preventing project switching in sidebar/picker, matching `project-tools` busy behavior), increment `writeGen` (fencing overlapping pre-removal settings polls), disable the confirmation buttons, and show "Removing…" on the confirm button.
  - On `200 OK`:
    - Mutate local `settings` optimistically using the returned `{ machine, path }`: append `{ machine: res.machine, path: res.path }` to `settings.disconnected_projects` (if absent), and filter out any `settings.saved_dirs` entry matching `(canon(entry.machine), normPath(entry.path)) === (canon(res.machine), normPath(res.path))`. Do **not** advance `lastSettingsRev` locally; leave `loadSettings()` to load and acknowledge the new revision (while `writeGen` prevents an older in-flight `loadSettings()` from overwriting the optimistic state).
    - Prune the removed path from local `discovery` cache for that machine, clear `selection = null`, reset confirmation state, set `busy = false`, call `syncUrl()`, `refreshView()`, and trigger background refreshes of `loadSettings()`, `loadThreads()`, and `loadFeatures()`.
  - On error (`409`, `502`, network failure):
    - Keep the project selected and confirmation open, set `busy = false`, re-enable buttons, and show the server's `error` message inline inside the Remove section (`role="alert"`), plus trigger `loadThreads()` / `loadFeatures()` so updated active-thread counts (including on a freshness `409` or partial-archive `409`) are reflected immediately.
  - Switching projects or tabs resets the inline confirmation state and clears any previous remove error.

### 8. Validation commands

- Add `test/app-remove-project.spec.js` to `viewer/test/firefox-specs.js` (per `CONTRIBUTING.md:94`, because it checks phone-viewport horizontal overflow and layout).
- Unit & API tests (including the picker-selected `name-guard` check):
  ```bash
  node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js machine/test/name-guard.test.js
  ```
- Browser Playwright tests (desktop + 390×844 phone viewport, Chromium + Firefox via `viewer/playwright.config.js`):
  ```bash
  npm --prefix viewer run test:browser -- test/app-remove-project.spec.js test/app-views.spec.js test/app-new-thread.spec.js test/app-project-tools.spec.js
  ```
- Note: Whole-suite verification (`bash test-support/full-run.sh`) is run by the pusher per root `AGENTS.md` ("Test picker and full run").

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Rare path: `hub.archive` sets `thread.archived = true` even if a machine returns a non-rebase `kept` worktree after a failed WIP commit or worktree removal (`machine/service.js:1546-1567`, `viewer/app/threads.js:277`). | Requires a corrupted local git worktree or disk/permission failure on the machine, outside normal healthy-machine running (`realism.md`). Work is kept on disk and the archived thread remains accessible in Threads → Archived; blocking disconnect here would permanently trap the project because the thread is already archived. | review-round-2 |
| Rare path: A failed handoff Undo leaving a retryable op on an archived thread, followed by project removal and a later `retry-handoff` reactivating that thread. | Requires two unlikely events together (failed Undo + disconnecting the project before retrying, then retrying later); outside normal use (`realism.md`). | review-round-3 |
| Rare path: Importing a handoff file whose thread ID already exists on a different disconnected project while selecting a connected folder. | Requires reusing an existing thread ID across two different projects with one disconnected; outside normal use (`realism.md`). | review-round-3 |
| Rare path: A second tab adding the exact same folder via `addSavedDir` during the brief removal window while another tab is archiving its threads. | Simultaneous opposite actions on the exact same project from two tabs during removal; outside normal use (`realism.md`). | review-round-3 |
| Rare path: Toggling Project leads off and back on during the sub-second window between Step 1 (`stop_pending`) and Step 3 (`disconnected_projects` write) while the machine is offline. | Sub-second race between two actors combined with an offline machine (`realism.md`). | review-round-3 |
| Rare path: One agent exiting and a different agent starting on the exact same confirmed thread while the confirmation prompt is open, keeping `expected_active_thread_ids` and `expected_live_sessions` numerically identical. | Two concurrent lifecycle transitions on an already-confirmed thread in the confirmation window (`realism.md`). | review-round-3 |
| Rare path: A dropped start response leaving a project lead marked `live: false` with `unanswered_start` at the exact time the user disconnects that project while the machine is offline. | Requires a dropped start response combined with an offline machine and disconnecting that project (`realism.md`); existing `projectLead.stop` itself only stops `live` sessions. | review-round-4 |
| Rare path: A session start mid-preflight (between passing the gate and saving `live: true`) or an `unanswered_start` retry firing in the exact seconds the user clicks Remove on that same project. | Sub-second/mid-preflight race between two actors (`realism.md`). | review-round-4 |
| Rare path: A stub card (`hub.js:247` → `threads.js:122`) and a handoff import (`handoff-import.js:19`) for the exact same thread racing on opposite lock orders (`withThread` vs `withProject`) can deadlock. | Requires a live lead emitting a stub card on a thread at the exact millisecond the user imports a handoff file for that same thread; sub-second race between two actors (`realism.md`). | verification-1 |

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

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Clarified IDEA.md Constraints and Spec §3, §6, §7 regarding Wheelchair's standard archive (`WIP: archived` on `wc/<thread-id>` branches + removing linked thread worktrees vs. user's project folder/files untouched).
- Dropped `State.removeProject` / `projects.json` modification (D7); disconnection is now a single atomic `settings.update` write.
- Removed `createThread` reconnect hook and added `409` refusal in `createThread` for disconnected or removing projects; reconnecting is exclusively via `POST /settings/saved-dirs` (D8).
- Added `hub.removingProjects` per-project lock and `expected_active_threads` freshness check to `POST /projects/remove` (§3, §7).
- Updated `projectLead.guard`, `projectLead.ensure`, and `projectLead.machineSeen` to block/retry disconnected projects (§3).
- Fixed §8 Playwright command (`npm --prefix viewer run test:browser -- ...`) and added `viewer/test/firefox-specs.js` requirement.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Active threads on a permanently offline/removed machine return `502` on removal; Spec should state whether this is intended | upheld | Clarified in §3 Step 2 that requiring machine reachability when active threads exist is intentional so worktrees/sessions aren't silently orphaned, with explicit `502` copy |
| intent | minor | D5 still mentions removing path from `projects.json` while D7 supersedes it | declined | Decision Log is append-only ("never an edit"); D7 explicitly supersedes that part of D5 and Spec §2/§6 are unambiguous |
| mechanics | blocking | `removingProjects` Set alone does not serialize `createThread` async save or `createStub` with removal's snapshot | upheld | Added `hub.withProject(key, fn)` per-project serialization wrapping `removingProjects` entry and thread admission+save in `createThread` and `createStub` (§3, §5) |
| mechanics | blocking | Handoff import and Undo bypass `removingProjects` and `disconnected_projects` | upheld | Applied the `hub.withProject` + disconnected gate to `handoff-import.js` import and `handoff-ops.js` Undo (§3, §5) |
| mechanics | blocking | §3 Step 1 checks project lead `live` before acquiring `hub.withThread(lead.id)` | upheld | Updated §3 Step 1 to acquire `hub.withThread(lead.id)` and re-read `hub.thread(lead.id)` before checking `live` and stopping |
| mechanics | major | `projectLead.change(hub, true)` clears `stop_pending` on disconnected project leads too | upheld | Updated §3 Step 1 so `projectLead.change(hub, true)` preserves `stop_pending` for disconnected projects |
| mechanics | major | Freshness check compares only active thread count, missing swapped threads or newly started live sessions | upheld | Replaced `expected_active_threads` with `expected_active_thread_ids` (sorted array) and `expected_live_sessions` (§3, §7) |
| mechanics | major | `hub.archive` can set `archived = true` with a non-rebase `kept` worktree after a failed WIP commit or worktree removal | accepted-risk | Rare path per `realism.md` (requires broken worktree or disk/permission error); recorded in Accepted Risks |
| mechanics | minor | Pre-removal `GET /settings` poll can overwrite local disconnection without a returned `settings_revision` | upheld | Returned `settings_revision` from `POST /projects/remove` and updated `lastSettingsRev`/`writeGen` in `projects.js` (§3, §7) |
| mechanics | minor | Saved folder with no threads gets "project no longer listed" on dormant templates after `saved_dirs` is removed | upheld | Documented in §6 as expected behavior until reconnected |
| mechanics | minor | Worker checkouts commit on `wc-<thread-id>-w<n>` branches, not just `wc/<thread-id>` | upheld | Updated IDEA.md Constraints and Spec §3, §6, §7 to say "their respective thread/worker branches" / "its branch" |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Added `hub.withProject(key, fn)` per-project serialization for `POST /projects/remove`, `createThread`, `createStub`, `handoff-import.js` import, and `handoff-ops.js` Undo (§3, §5).
- Updated §3 Step 1 to acquire `hub.withThread(lead.id)` and re-read before checking `live`, and to preserve `stop_pending` in `projectLead.change(hub, true)` for disconnected projects.
- Replaced `expected_active_threads` with `expected_active_thread_ids` and `expected_live_sessions` (§3, §7).
- Returned `settings_revision` from `POST /projects/remove` and fenced overlapping settings polls in `projects.js` (§3, §7).
- Clarified offline-machine `502` intent (§3), dormant template label for threadless folders (§6), and thread/worker branch wording (IDEA.md Constraints, §3, §6, §7); recorded non-rebase `kept` worktrees in Accepted Risks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | — | — |
| mechanics | blocking | Freshness `live_sessions` counts hidden `stop_pending` project leads when Project leads are off, causing permanent `409` mismatch with browser | upheld | Scoped `live_sessions` in §3 freshness check to include a project lead only when `projectLead.isOn(hub)` is true, matching `visible()` |
| mechanics | blocking | `restartLead` / `startSession` can restart an archived thread from a stale tab after removal | upheld | Added disconnected/removing gate to `restartLead` and `startSession` (§3, §5) |
| mechanics | blocking | Failed Undo followed by removal then `retry-handoff` can reactivate the thread | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | major | Handoff import with an existing thread ID on a different disconnected project | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | major | Second tab calling `addSavedDir` during the removal window | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | major | Toggling Project leads off/on in the sub-second window between Step 1 and Step 3 on an offline machine | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | major | One agent exiting and another starting on the same confirmed thread during confirmation | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | minor | §7 tells `projects.js` to update settings lists from response, which only returns `{ machine, path, settings_revision }` | upheld | Specified explicit local list mutation in §7 using returned `{ machine, path, settings_revision }` |
| mechanics | minor | §8 validation command omits `app-handoff-import.test.js` and `app-handoff-ops.test.js` | upheld | Added both test files to §8 |

### Round 4 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Scoped `live_sessions` in §3 freshness check to include a project lead only when `projectLead.isOn(hub)` is true, matching `visible()` in `viewer/app/assistant.js`.
- Added disconnected/removing project gate to `restartLead` (`viewer/app/threads.js:145`) and `startSession` (`viewer/app/sessions.js`) in §3 and §5.
- Specified explicit local `settings.disconnected_projects` and `settings.saved_dirs` mutation in §7 using `{ machine, path, settings_revision }` returned by `POST /projects/remove`.
- Added `viewer/test/app-handoff-import.test.js` and `viewer/test/app-handoff-ops.test.js` to §8 validation commands.
- Recorded 5 rare-path findings from Round 3 in Accepted Risks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | — | — |
| mechanics | blocking | Step 1 stops only one matching project lead; legacy lead records with different path spellings could leave another running | downgraded | Downgraded to minor (`project-lead.js:31-36` `find()` already assumes at most one lead per normalized path) and fixed §3 Step 1 to iterate all matching `project_lead` threads |
| mechanics | blocking | Dropped start response leaving `live: false` with `unanswered_start` on a project lead is skipped by Step 1 | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | major | Session start mid-preflight or `unanswered_start` retry firing during confirmation can miss the freshness check | accepted-risk | Rare path per `realism.md`; recorded in Accepted Risks |
| mechanics | minor | Assigning `lastSettingsRev` from the remove response can acknowledge unrelated settings changes if `loadSettings()` fails | upheld | Stopped advancing `lastSettingsRev` from remove response in §7; `writeGen` fences older polls while `loadSettings()` acknowledges the revision |
| mechanics | minor | Disconnected project leads' unanswered cards still show in "Needs you" and nav badge | upheld | Filtered disconnected `project_lead` threads out of `visible()` in `viewer/app/assistant.js` (§4) |
| mechanics | minor | §8 omits `node --test machine/test/name-guard.test.js` selected by `pick-tests.js` for `viewer/` changes | upheld | Added `machine/test/name-guard.test.js` to §8 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub backend: project identity, `disconnected_projects` persistence, `POST /projects/remove`, admission/session/lead gates, `/new-thread` & `visible()` filtering, `addSavedDir` reconnect, `API.md`, Node tests (tricky) | `viewer/app/{settings,hub,project-lead,assistant,threads,sessions,handoff-import,handoff-ops,routes}.js`, `viewer/app/API.md`, `viewer/test/app-remove-project.test.js` | standard / gpt-6.1-terra | `wc-f13730ee60ce-worker-2` | `node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js machine/test/name-guard.test.js` | done |
| T1b | Backend integration test coverage & polish (`projectAdmission` settings guard, `projectLead.ensure` return value, full HTTP/hub tests in `app-remove-project.test.js`) (tricky) | `viewer/app/settings.js` (`projectAdmission`), `viewer/app/project-lead.js` (`ensure`), `viewer/test/app-remove-project.test.js` | standard / gpt-6.1-terra | `wc-f13730ee60ce-worker-5` | `node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js machine/test/name-guard.test.js` | done |
| T2 | Projects page UI: Settings Remove section & inline confirmation matching desktop/phone mockups, catalog filtering, poll fencing (`writeGen`), Playwright spec + `firefox-specs.js` (tricky) | `viewer/pages/projects.{html,js}`, `viewer/pages/views.css`, `viewer/test/app-remove-project.spec.js`, `viewer/test/firefox-specs.js` | standard / claude-sonnet-5-5 | `wc-f13730ee60ce-worker-4` | `npm --prefix viewer run test:browser -- test/app-remove-project.spec.js test/app-views.spec.js test/app-new-thread.spec.js test/app-project-tools.spec.js` | done |

## Log

- 2026-11-29: IDEA.md confirmed (`mode: thorough`). Checked `session leads`: no overlapping threads. Started designer for Projects Settings remove control and confirmation flow.
- 2026-11-29: Logged D3–D6, stopped designer, re-checked `session leads` (no overlaps), finalized Spec, set `status: ready-for-review`.
- 2026-11-29: Triaged Round 1 (12 findings, all upheld); updated IDEA.md Constraints and PLAN.md (D7, D8, Spec §1–§8), starting Round 2.
- 2026-11-29: Triaged Round 2 (9 upheld, 1 declined, 1 rare-path accepted-risk); updated IDEA.md Constraints and PLAN.md, starting Round 3.
- 2026-11-29: Triaged Round 3 (intent clean; mechanics 4 upheld, 5 rare-path accepted-risks). Applied fixes and paused at 3-round review budget (`needs` card posted).
- 2026-11-29: Collin pressed Keep going; ran Round 4 (intent clean; mechanics 1 downgraded+fixed, 3 minor upheld+fixed, 2 rare-path accepted-risks). Round 4 clean. Added Spec Mermaid diagram, set `status: approved`, Ready check passed (hub/service reachable, Codex preflight 237h remaining).
- 2026-11-29 — Choice: T1, `viewer/app/settings.js`: placed shared project identity and admission helpers (`canonicalMachine`, `projectKey`, `isDisconnected`, `projectAdmission`, `withProject`) in `settings.js`.
- 2026-11-29 — Choice: T1, `viewer/app/routes.js`: treated thrown archive errors with status 502 or 504 (or missing status defaulted to 502) as machine-unreachable failures.
- 2026-11-29 — T1 accepted (band: self): merged `wc-f13730ee60ce-w2`, 140/140 Node tests pass; dispatched T1b (integration tests + polish) and T2 (Projects page UI + Playwright spec) in parallel.
- 2026-11-29 — Choice: T1b, `viewer/test/app-remove-project.test.js`: exercised the in-flight removal lock directly against a real Hub instance because the isolated HTTP server runs in a separate process.
- 2026-11-29 — T1b accepted (band: self): merged `wc-f13730ee60ce-w5`, 146/146 Node tests pass.
- 2026-11-29 — Choice: T2, `viewer/test/firefox-specs.js`: listed bare filename `'app-remove-project.spec.js'` (not `'test/...'`) as required by `playwright-projects.test.js`.
- 2026-11-29 — Choice: T2, `viewer/pages/projects.js`: separated `removing` lock and `removeGen` poll counter from Project tools `busy`/`writeGen`, disabled tabs and Remove buttons until initial data settles, cleared `lastSettingsRev` on failed removal, kept the in-flight project visible until POST answers, and managed focus on open/cancel.
- 2026-11-29 — T2 accepted (band: self): posted 3 build screenshots (`image` cards with mockups), merged `wc-f13730ee60ce-w4`, 345 passed / 30 skipped Playwright tests (Chromium + Firefox) and 12/12 `playwright-projects`/`app-pages` tests pass. Set `status: verifying`, wrote `COMPLETION.md`.
- 2026-11-29 — Choice: R1-2, `viewer/pages/projects.js`: appended `<title || id>: <reason>` entries joined by `; ` after a space on any non-OK response carrying `body.failed`.
- 2026-11-29 — R1-2 accepted (band: self): merged `wc-f13730ee60ce-w7`, 18/18 Chromium + Firefox Playwright tests pass.
- 2026-11-29 — R1-1 accepted (band: self): merged `wc-f13730ee60ce-w6`, 147/147 Node tests pass. Starting verification attempt 2.
