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

## Spec

### Mockups

- `docs/plans/remove-project/artifacts/mockup-settings-desktop.html` — Projects → Settings tab showing the bottom "Remove project" section — 1280×800
- `docs/plans/remove-project/artifacts/mockup-confirm-desktop.html` — Projects → Settings tab with the inline confirmation open (active threads + running agent warning, files-on-disk reassurance, Cancel and Remove buttons) — 1280×800
- `docs/plans/remove-project/artifacts/mockup-confirm-phone.html` — Inline confirmation on a phone screen with ≥44 px touch targets and no horizontal overflow — 390×844

### 1. Project identity and canonicalization

- A project identity for disconnection is the pair `(machine, path)`:
  - `path` is normalized with `normalizeProjectPath(path)` (`viewer/app/state.js:48-50`, stripping trailing slashes while preserving `'/'`).
  - `machine` is canonicalized on the hub against `hub.state.machines()`: resolve `machine` via `hub.state.resolveMachine(machines, machine)` and compare against `hub.state.resolveMachine(machines, 'hub')`. If `machine === 'hub'` or it resolves to the same machine entry as `'hub'`, canonicalize it to `'hub'`. Otherwise, if resolved, use its canonical registry key (`entry.name` or matching key in `machines`); if not found in `machines` (for example, an already-removed machine), keep `machine.trim()`.
- Comparison helper: two entries match when their canonical machine equals and `normalizeProjectPath(path)` equals.

### 2. Persistence (`settings.json` and `projects.json`)

- **Settings (`viewer/app/settings.js`):**
  - Add `disconnected_projects: []` to `defaults()`.
  - Each entry is `{ machine: string, path: string }`.
  - On load (`normalize` in `viewer/app/settings.js`), coerce `disconnected_projects` to an array of valid `{ machine, path }` objects (trimming non-empty `machine`, normalizing non-empty `path` with `normalizeProjectPath`, deduplicating by `[machine, path]`, dropping malformed entries).
  - Include `disconnected_projects` in `publicSettings` (`GET /settings`) so the Projects page can filter its catalog immediately and react to removals across tabs via the existing `settings_revision` poller.
- **Registry (`viewer/app/state.js`):**
  - Add `removeProject(project)` on `State`, serialized through `this.queued(this.projectsPath, ...)` like `addProject`: reads `projects.json`, removes `normalizeProjectPath(project)` if present, and writes back atomically.

### 3. Disconnecting a project (`POST /projects/remove`)

- **Route (`viewer/app/routes.js`, documented in `viewer/app/API.md`):**
  - `POST /projects/remove` with JSON body `{ machine, path }`.
  - Validate `path`: must be a non-empty string (`400 'path is required'`). Normalize with `normalizeProjectPath(path.trim())`.
  - Validate `machine`: default to `'hub'` if omitted/empty; if provided, must be a string (`400 'machine must be a string'`). Canonicalize per Section 1.
- **Step 1 — Stop the project lead (if any):**
  - Find any `thread.project_lead` thread whose `(canonicalMachine, normalizeProjectPath(thread.project))` matches the target.
  - If found and it has any live session, stop it inside `hub.withThread(lead.id, ...)` using `projectLead.stop` (export `stop` from `viewer/app/project-lead.js`), which marks `thread.stop_pending = true` if the machine cannot be reached or the stop is pending.
  - Update `projectLead.machineSeen` (`viewer/app/project-lead.js:137-158`) so a `stop_pending` project lead is retried on machine contact not only when `!await isOn(hub)`, but also when the project currently has no active ordinary threads (`!(await projects(hub, registry, threads)).has(key)`).
  - Clear `thread.stop_pending` when a project lead is later used again (`projectLead.ensure` or `projectLead.message`).
- **Step 2 — Stop and archive all active ordinary threads for `(machine, path)`:**
  - Find all threads from `await hub.allThreads()` where `!special(thread) && !thread.archived` and `(canonicalMachine(thread.machine), normalizeProjectPath(thread.project))` matches the target.
  - For each matching active thread, call `await hub.archive(thread.id)` (which runs inside `hub.withThread`, stops live sessions, closes open asides, and archives the thread on its machine).
  - Inspect each result:
    - If `hub.archive` throws (for example `409 'Retry the unfinished import first'`, or machine unreachable `502`/network error), record `{ id, title: thread.title || thread.id, reason: error.message, status: error.status || 502 }` in `failed`.
    - Otherwise re-read the thread (`await hub.threadSnapshot(thread.id)`); if `!current.archived` (for example `result.pending === true`, rebase in progress, or `uploads_removed === false`), record `{ id, title: thread.title || thread.id, reason }` in `failed` with a clear plain-language reason (e.g. `'waiting for a session to stop'`, `'rebase in progress'`, or `'could not remove uploads'`).
    - Otherwise increment `archived`.
  - If `failed.length > 0`:
    - Do **not** add the project to `disconnected_projects` and do **not** remove it from `saved_dirs` or `projects.json` (so the user still sees the project and its remaining active thread(s) to fix or retry).
    - Return HTTP `502` if every failure was due to machine unreachability, otherwise HTTP `409`, with JSON body `{ error: "<plain-language summary naming why removal could not finish>", archived, failed }`.
- **Step 3 — Record disconnection and clean up saved/registry lists:**
  - Only when `failed.length === 0` (including when there were 0 active threads, even if the machine is currently offline):
    - Inside `settings.update(hub, ...)`:
      - Remove every `saved_dirs` entry matching `(canonicalMachine, normalizedPath)` (comparing canonical machine and `normalizeProjectPath(entry.path)`).
      - Append `{ machine: canonicalMachine, path: normalizedPath }` to `disconnected_projects` if not already present (idempotent).
    - Check whether `normalizedPath` is still referenced on any **other** connected machine (either another entry in the updated `settings.saved_dirs` with `normalizeProjectPath(entry.path) === normalizedPath`, or any non-special unarchived thread on another machine with `normalizeProjectPath(t.project) === normalizedPath`). If not, call `await hub.state.removeProject(normalizedPath)`.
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
  - Note: Archived threads for a disconnected project remain in `threads` (for the Threads page's Archived section per D5), but `buildCatalog()` skips them because their key is in `disconnected`.

### 5. Reconnecting a disconnected project

- **Via Saved directories (`addSavedDir` in `viewer/app/routes.js:234-250`):**
  - After `checkProject` succeeds, inside the existing `settings.update(hub, ...)`, remove any entry in `current.disconnected_projects` matching `(canonicalMachine, normalizeProjectPath(checked.path))`.
- **Via New Thread (`createThread` in `viewer/app/threads.js:63-88`):**
  - After `checkProject` succeeds and the thread is saved (`await hub.save(thread)` and `await hub.state.addProject(thread.project)`), remove any matching `(canonicalMachine, thread.project)` from `disconnected_projects` via `settings.update` (only writing if a matching entry is present).

### 6. Dormant data and non-goals

- Disconnecting a project does **not** delete or modify:
  - The repository directory, git history, `.mcp.json`, or working files on disk.
  - Archived thread transcripts or records.
  - Project lead thread records (only live sessions are stopped).
  - `project_verification`, project-scoped templates, project-scoped lessons, or machine-local tool keys.
- No "Disconnected projects" list is added to the global Settings page (D4).

### 7. Projects page UI (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css` / `settings.css`)

- **Remove section in `#panel-settings`:**
  - Placed below `#project-tools`, matching `mockup-settings-desktop.html`: heading "Remove project", plain-language explanation that disconnecting removes the project from Wheelchair without deleting files on disk, and a danger-styled "Remove from Wheelchair" button.
- **Inline confirmation state:**
  - Clicking "Remove from Wheelchair" opens the inline confirmation panel matching `mockup-confirm-desktop.html` and `mockup-confirm-phone.html` (≥44 px touch targets, no horizontal overflow at 390 px width).
  - The confirmation dynamically computes counts for the currently selected `(selection.machine, selection.path)` from the loaded `threads` list:
    - `activeThreads`: count of ordinary threads (`!t.archived && !t.assistant && !t.project_lead`) matching the selected project.
    - `liveSessions`: count of sessions with `s.live === true` across those active threads plus any matching `t.project_lead` thread.
  - Copy reflects the actual counts:
    - When `activeThreads > 0`: states how many active threads will be stopped and archived (and, if `liveSessions > 0`, how many running agents will be stopped).
    - When `activeThreads === 0`: states there are no active threads (and mentions stopping the project lead if it has a live session).
    - Always reassures the user that repository files on disk are not deleted and that the project can be reconnected later by adding its folder path again.
  - Buttons: **Cancel** (closes inline confirmation) and **Remove project** (danger button).
- **In-flight and result handling:**
  - While the `POST /projects/remove` request is in flight: set `busy = true` (preventing project switching in sidebar/picker, matching `project-tools` busy behavior), disable the confirmation buttons, and show "Removing…" on the confirm button.
  - On `200 OK`:
    - Update local `settings.disconnected_projects` and `settings.saved_dirs` immediately, prune the removed path from local `discovery` cache for that machine, clear `selection = null`, reset confirmation state, set `busy = false`, call `syncUrl()`, `refreshView()`, and trigger background refreshes of `loadSettings()`, `loadThreads()`, and `loadFeatures()`.
  - On error (`409`, `502`, network failure):
    - Keep the project selected and confirmation open, set `busy = false`, re-enable buttons, and show the server's `error` message inline inside the Remove section (`role="alert"`), plus trigger `loadThreads()` / `loadFeatures()` so any threads that did archive before the failure are reflected accurately.
  - Switching projects or tabs resets the inline confirmation state and clears any previous remove error.

### 8. Validation commands

- Unit & API tests:
  ```bash
  node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js
  ```
- Browser Playwright tests (desktop + 390×844 phone viewport):
  ```bash
  npx --prefix viewer playwright test test/app-remove-project.spec.js test/app-views.spec.js test/app-new-thread.spec.js test/app-project-tools.spec.js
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

**Lanes:** *(pending)*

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

- 2026-11-29: IDEA.md confirmed (`mode: thorough`). Checked `session leads`: no overlapping threads. Started designer for Projects Settings remove control and confirmation flow.
- 2026-11-29: Logged D3–D6, stopped designer, re-checked `session leads` (no overlaps), finalized Spec, set `status: ready-for-review`.
