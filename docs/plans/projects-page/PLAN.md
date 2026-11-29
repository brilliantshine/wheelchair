---
slug: projects-page
status: ready-for-review
created: 2026-11-28
---

# Rework Features into Projects

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all open questions settled.)

## Watch List

(Empty — Watch List #1 (`viewer/app/API.md` missing `PUT /settings/project-verification` and `project_verification`) folded into Spec section 6.)

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough plan mode | Collin chose Thorough on the mode question card | user |
| 2 | Give each project **Work** and **Settings** tabs | Collin chose tabbed Work / Settings structure over a combined single-page view or replacing the stage board | user |
| 3 | Serve the reworked page at `/wheelchair/app/projects`; redirect `/wheelchair/app/features` to `/wheelchair/app/projects` and `/wheelchair/app/settings#tools` to `/wheelchair/app/projects` | Preserves existing bookmarks and links per IDEA.md Constraints | defaulted |
| 4 | Rename the top-nav tab from `Features` to `Projects`, and point the brand link and Needs badge to `/wheelchair/app/projects` | Aligns navigation with the reworked Projects page | defaulted |
| 5 | Keep verification defaults path-keyed in `settings.json` and served via `PUT /settings/project-verification` | IDEA.md Not doing: do not change how verification levels work under the hood | defaulted |
| 6 | Remove **Verification defaults** from Settings → Threads and remove the **Project tools** category from Settings | IDEA.md: global Settings holds only app-wide preferences and defaults | defaulted |
| 7 | Each project's Settings tab holds **Verification default** and **Project tools** only; project-scoped behavior templates and lessons stay in Settings → Agent behavior | Keeps project Settings focused without splitting the behavior-template editor across two pages | user |
| 8 | Keep **All projects** at the top of the sidebar showing the combined Work view (Needs you + stages across all projects, no Settings tab); selecting any individual project shows **Work** and **Settings** tabs | Preserves the cross-project Needs you and stage overview while giving every project its own tabbed view | user |
| 9 | List each `(machine, exact path)` from threads, saved directories, and discovered projects on reachable machines in the Projects sidebar (showing the machine name to disambiguate duplicate folder names) | Matches `/new-thread` and Project tools so any repo can be configured right away | user |
| 10 | Agreed to the three Projects page mockups: `docs/plans/projects-page/graphs/mockup-projects-settings-desktop.html` (1280×800), `docs/plans/projects-page/graphs/mockup-projects-work-desktop.html` (1280×800), and `docs/plans/projects-page/graphs/mockup-projects-settings-phone.html` (390×844) | Collin approved the desktop and phone layouts | user |
| 11 | Keep exact stored path strings (no trailing-slash trimming) for project identity and verification reads/writes; preserve the mounted Project tools host when toggling Work ↔ Settings on the same project; show an explicit shared-scope hint on Verification default when multiple machines share the same path | Fixes Round 1 review findings: prevents trailing-slash key mismatches, prevents losing open tool forms on tab switch, and makes path-keyed verification scope explicit across machines | review-round-1 |

## Spec

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| `docs/plans/projects-page/graphs/mockup-projects-settings-desktop.html` | Projects page, selected project, Settings tab (desktop) | 1280×800 |
| `docs/plans/projects-page/graphs/mockup-projects-work-desktop.html` | Projects page, selected project, Work tab (desktop) | 1280×800 |
| `docs/plans/projects-page/graphs/mockup-projects-settings-phone.html` | Projects page, selected project, Settings tab (phone) | 390×844 |

### 1. Routes, navigation, and redirects

1. **Server page routing (`viewer/server.js`):**
   - Add `'projects'` to `APP_PAGES` (`viewer/server.js:1710`).
   - Keep `'features'` in `APP_PAGES` and, after the cookie/token auth check in `handleAppPage` (next to the `sessions` redirect at `viewer/server.js:1777`), redirect `name === 'features'` with HTTP `302`, `location: /wheelchair/app/projects` (preserving `url.search` if non-empty), and `cache-control: no-store`.
   - Remove the superseded `viewer/pages/features.html` and `viewer/pages/features.js` once `viewer/pages/projects.html` and `viewer/pages/projects.js` are in place.
2. **Top navigation (`viewer/pages/nav.js`):**
   - Rename the first nav item from `['features', 'Features', '/wheelchair/app/features']` to `['projects', 'Projects', '/wheelchair/app/projects']`.
   - Point the brand link (`brand.href`) and the Needs badge (`needs.href`) to `/wheelchair/app/projects`.
   - Keep `GET /features` as the backend endpoint for stage grouping and needs (unchanged API contract; consumed by `projects.js`, `threads.js`, and `nav.js`).
3. **Settings `#tools` redirect (`viewer/pages/settings.js`):**
   - When `settings.js` parses `#tools` (on initial load or `hashchange`), redirect the browser to `/wheelchair/app/projects` via `window.location.replace('/wheelchair/app/projects')` instead of falling back to `you`.

### 2. Projects page (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css`)

1. **Page shell (`viewer/pages/projects.html`):**
   - Title: `Projects`.
   - `<header id="app-nav" data-current="projects"></header>`.
   - Loads `theme-palette.js`, `theme.js`, `background.css`, `background.js`, `app.css`, `views.css`, `settings.css` (or shared project-tools styles so `.pt` and `.seg-radio` match the mockups without duplicating CSS rules), `nav.js`, `project-tools.js`, and `projects.js`.
2. **Project discovery and identity (`(machine, exact path)`):**
   - Resolve machine aliases consistently with `viewer/pages/threads.js`: map the hub machine's hostname alias (where `group.hub === true` in `/sessions`) to `'hub'` (or match the canonical machine name returned by `/new-thread` and `/sessions`).
   - **Keep exact stored paths verbatim** (do **not** trim trailing slashes) for `(canonicalMachine, path)` identity, URL query parameters, `/project-tools/read`, and `PUT /settings/project-verification`, matching `viewer/pages/threads.js`, `viewer/pages/new.js`, and `viewer/app/settings.js`. Use `base(path)` (which splits on `'/'` and filters empty segments) only for display labels.
   - Build the project catalog from two data sources:
     - **Live 5-second poll** (via `window.wcPoller`): `GET /features`, `GET /threads?view=list`, `GET /sessions`, and `GET /settings` (for `project_verification`, `saved_dirs`, and `default_project_folder`). Reconcile `settings.saved_dirs` on every settings poll so directories added or removed in another tab update immediately.
     - **Discovery fetch** (`GET /new-thread?machine=<m>` for each machine listed in `/sessions`, falling back to `'hub'` if `/sessions` has none): runs on initial load, whenever the set of reachable machine names changes, and whenever `settings.default_project_folder` changes. Merge `saved` (keeping custom `name` if provided), `found`, and `previous` paths for that machine. If a machine's `/new-thread` request fails or returns `found_error`, keep any projects already known from threads or `settings.saved_dirs` for that machine, do not block the rest of the page, and retry discovery for that failed machine on a 30-second backoff during poll ticks until it succeeds.
   - Deduplicate entries by `(canonicalMachine, path)`.
   - Compute `active` feature count (non-`done` features matching `(machine, path)`) and `needs` count (items in `features.needs` whose thread matches `(machine, path)`) per project.
   - **Disambiguation:** Show each project's folder basename (`base(path)`), or its saved-dir custom name if different. When two entries share the same display label:
     - If they are on different machines, display the machine name beside/under the label.
     - If they are on the same machine with different paths, display the parent path (or full path) to distinguish them.
   - **Sidebar ordering:**
     - **All projects** button at the top, showing total active features count and, when total needs > 0, `· N need(s) you` in the warning color (matching the mockup and individual project rows).
     - Individual projects below, sorted deterministically by display name (case-insensitive), then machine name, then full path. Each row shows active count and, when `needs > 0`, `· N need(s) you` in the warning color.
     - **Machines** section below the divider, unchanged from Features (each machine links to `/wheelchair/app/agents`, showing hub pill or session count / unreachable).
3. **URL state and selection:**
   - Read initial selection from query parameters: `?machine=<m>&project=<path>&tab=work|settings`.
   - When `machine` and `project` are absent (or empty), **All projects** is selected.
   - When a specific project is selected, default `tab` to `work` unless `tab=settings` is specified.
   - Updating selection or tab updates the URL with `history.replaceState` so reload and bookmarks stay on the same project and tab.
   - If the URL names a `(machine, path)` not yet in the discovered catalog (for example before discovery completes), keep it selected while discovery loads; if it still isn't listed after discovery finishes, synthesize an entry for it if `machine` and `path` are non-empty so direct links keep working.
4. **All projects view:**
   - Displays no **Work / Settings** tab bar.
   - Shows the **Needs you** section (hidden when empty) and the six stage columns (**Idea**, **Planning**, **Review**, **Building**, **Verifying**, **Done** — with the existing `DONE_SHOWN = 3` collapse/expand toggle) across all projects, matching the existing Features view behavior.
5. **Selected project view — header and tabs:**
   - Project header displays the project name, its full path, and machine badge.
   - Tab bar (`role="tablist"`) with two tabs (`role="tab"`, `aria-selected`): **Work** and **Settings**.
   - **Work tab (`role="tabpanel"`):**
     - Shows **Needs you** filtered to threads matching the selected `(machine, path)` (hidden when empty).
     - Shows the six stage columns filtered to features matching the selected `(machine, path)`.
     - Shows the empty state when the selected project has no features yet.
   - **Settings tab (`role="tabpanel"`):**
     - **Verification default** section:
       - Heading `Verification default` (`h2`), hint text `"Choose the default for new threads in this project. You can override it for a thread."` (authoritative copy), and `Full` / `Quick` / `Skip` segmented radio (`role="radiogroup"`, `role="radio"`, `aria-checked`), plus the three-line legend carried over from `viewer/pages/settings.js:1411` (`Full · Existing verification and post-done check`, `Quick · One verifier checks build, tests and the main request; no post-done check`, `Skip · No verification or post-done check`).
       - **Shared-scope notice:** Because `project_verification` is keyed by path (Decision 5), whenever more than one machine in the project catalog has an entry with the same `selected.path`, render a clear note under the control naming the other machine(s) (e.g. `"Shared with <other machines> (same path)."`), so changing the default never silently surprises the user on another machine.
       - Saves via `PUT /settings/project-verification` with `{ project: selected.path, verification }`, using a serialized per-path save queue with inline status (`Saved` / error message) and rollback of `aria-checked` on failure.
       - Use a monotonic `writeGen` counter incremented before and after every `PUT /settings/project-verification` request (matching `localWriteGen` in `viewer/pages/settings.js:124-137`): discard `project_verification` from any `/settings` poll started before a write completed so stale polls never revert a saved radio selection.
     - **Project tools** section:
       - Mounts `window.ProjectTools.render(host, { machine: selected.machine, path: selected.path })`.
       - **Preserving drafts across Work ↔ Settings:** For the **same** selected `(machine, path)`, keep the Project tools host mounted and toggle visibility via `hidden` on the Work and Settings tab panels so switching between Work and Settings never discards open tool forms, unsaved drafts, or in-flight saves.
       - Do **not** unmount/remount on 5-second background polls while the same `(machine, path)` stays selected.
       - Call the returned `destroy()` cleanup and unmount only when switching to a **different** `(machine, path)` or to **All projects**.
6. **Phone layout (`<= 600px`):**
   - Matches `viewer/pages/views.css:99` and `mockup-projects-settings-phone.html`: at `max-width: 600px`, hide the left sidebar and render a compact project selector bar at the top of the main column (allowing switching between **All projects** and any project in the catalog), followed by the **Work / Settings** tabs (when a project is selected) and stacked content with no horizontal overflow.

### 3. Bound mode in `viewer/pages/project-tools.js`

1. Update `window.ProjectTools.render(container, options)` to accept an optional `options` object `{ machine, path }`:
   - When `options?.machine` and `options?.path` are provided (**bound mode**):
     - Render an `h2` (`Project tools`) and short lede (without the "Pick a project..." sentence), omit `.pt-picker` (no Machine or Project `<select>`), and initialize `state.machine = options.machine` and `state.path = options.path`.
     - Skip `loadPicker()` and call `readProject()` immediately.
     - Guard `applyLock()` so it only touches `machineSel`/`projectSel` when those elements exist and `destroyed` is false.
   - Keep the existing per-tool `Runs on Windows` control and WSL eligibility rules (`windowsEligible` on eligible HTTP tools only); the decorative switch shown below Keys in the mockups is illustrative only and does not replace the real per-tool control.
   - Return a cleanup handle `{ destroy() }` from `render()` that sets `destroyed = true`, increments `state.gen` / `state.readSeq`, and clears `unityPollTimer` (if active). Guard `applyLock()`, `startLoad()`, `endLoad()`, and async `finally` blocks on `!destroyed` (and scope DOM queries to the mount's own `.pt` root element rather than `container`) so a delayed response from a destroyed mount never touches a subsequent mount's controls.
   - Keep the unbound call signature `render(container)` working safely if anything calls it directly.

### 4. Global Settings cleanup (`viewer/pages/settings.js`, `viewer/pages/settings.html`)

1. Remove **Verification defaults** from Settings → Threads:
   - Remove `renderVerificationDefaults()`, `verificationOf`, `verificationSaves`, `verificationSave`, `syncVerificationRow`, `saveVerification`, and `verificationRow` from `viewer/pages/settings.js`.
   - Remove `renderVerificationDefaults()` from `renderThreadView()`.
   - Remove `d.projects` and `d.project_verification` from `blockSlice('thread-view')`.
   - Keep Tool steps, Merge pull requests when done, Delete the branch after merging, and Default project folder in Settings → Threads untouched.
2. Remove the **Project tools** category from Settings:
   - Remove `{ key: 'tools', ... }` from `CATEGORIES` and `tools: renderProjectTools` from the block renderer map in `viewer/pages/settings.js`.
   - Remove `projectToolsHost` and `renderProjectTools()` from `viewer/pages/settings.js`, and remove the `<script src="/wheelchair/assets/pages/project-tools.js" defer></script>` tag from `viewer/pages/settings.html`.
   - Keep the **Shared tools** category in Settings untouched (it is a global setting).
   - In `parseHash()` / `readHash()` (and `hashchange`), when the hash is `#tools`, redirect to `/wheelchair/app/projects` via `window.location.replace('/wheelchair/app/projects')`.

### 5. Non-goals

- Do not change the backend storage format for `project_verification` (stays path-keyed in `settings.json`) or the `/project-tools/*` machine-forwarding contract.
- Do not move project-scoped behavior templates or lessons out of Settings → Agent behavior, or Shared tools out of Settings → Shared tools.
- Do not change the Threads page or how individual threads override verification levels.

### 6. Documentation and router updates

- **`viewer/app/API.md`:** Document `PUT /settings/project-verification` (`{ project, verification }`, valid levels `full | quick | skip`) and the `project_verification` field in `GET /settings`. Update page route references from `/wheelchair/app/features` to `/wheelchair/app/projects` (noting `/wheelchair/app/features` redirects to `/wheelchair/app/projects`).
- **`viewer/AGENTS.md`:** Update the `pages/` and `pages/project-tools.js` entries so `projects.html`/`projects.js` replace `features.html`/`features.js`, `/wheelchair/app/features` is noted as redirecting to `/wheelchair/app/projects`, and `pages/project-tools.js` is owned by the Projects page's Settings tab rather than Settings.

### 7. Test updates and targeted validation commands

Update existing browser and Node tests that assert on the old Features page, Settings → Project tools, or Settings → Threads → Verification defaults, and add coverage for the new Projects page:
- Sidebar discovery + `(machine, exact path)` disambiguation + trailing-slash path preservation + live `saved_dirs` / `default_project_folder` updates + discovery retry.
- All projects vs selected project **Work / Settings** tabs (preserving open Project tools forms across Work ↔ Settings on the same project).
- Verification default saving inside Projects → Settings (including shared-scope hint when multiple machines share a path, and stale-poll protection).
- Project tools bound mode without pickers inside Projects → Settings.
- Phone layout (`<= 600px`) with no horizontal overflow — place this test in a spec listed in `viewer/test/firefox-specs.js` (e.g. `app-views.spec.js` or add the spec to `viewer/test/firefox-specs.js` per `CONTRIBUTING.md`).
- Redirects from `/wheelchair/app/features` and `/wheelchair/app/settings#tools` to `/wheelchair/app/projects`.

Targeted validation commands (no whole-suite or full-run commands here; the full run runs before push):

```bash
node --test machine/test/name-guard.test.js viewer/test/app-features.test.js viewer/test/app-settings.test.js viewer/test/app-verification-options.test.js viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-shared-tools-setting.test.js
npx --prefix viewer playwright test viewer/test/app-views.spec.js viewer/test/app-verification-options.spec.js viewer/test/app-project-tools.spec.js viewer/test/app-settings.spec.js viewer/test/app-ui.spec.js viewer/test/pages.spec.js viewer/test/theme-rendering.spec.js viewer/test/background-rendering.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Verify that switching projects in Projects → Settings while a Project tools read or save is in flight does not let the destroyed mount's `finally` / `applyLock` touch or disable the newly mounted project's controls. | review-round-1 |

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Verification default is path-keyed across machines while sidebar entries are `(machine, path)` and Project tools is per-machine, so changing one machine silently changes another without warning | upheld | Added shared-scope notice in Spec §2.5 naming other machines sharing `selected.path` |
| intent | minor | Spec phone breakpoint (`<= 899px`) differs from agreed mockup and `views.css:99` (`<= 600px`) | upheld | Updated Spec §2.6 breakpoint to `<= 600px` |
| intent | minor | Verification default hint and legend wording differed between Spec, mockup, and Settings | upheld | Specified authoritative hint and carried-over Settings legend copy in Spec §2.5 |
| intent | minor | All projects row omitted needs count shown in mockup | upheld | Added needs suffix to All projects row in Spec §2.2 |
| mechanics | blocking | Trimming trailing slashes from `selected.path` breaks existing path-keyed `project_verification` entries like `/repo/` | upheld | Spec §2.2 now preserves exact stored path strings verbatim without trimming trailing slashes |
| mechanics | major | Switching from Settings to Work on the same project destroyed Project tools host, losing open forms and unsaved edits | upheld | Spec §2.5 now keeps Project tools mounted and hides/shows tab panels for the same `(machine, path)`; only destroys on project switch or All projects |
| mechanics | major | Discovery only refreshed on machine reachability changes, leaving saved_dirs/default_project_folder stale and failing indefinitely on transient `found_error` | upheld | Spec §2.2 now reconciles `saved_dirs` every poll, refreshes discovery on `default_project_folder` change, and retries failed machine discovery on a 30s backoff |
| mechanics | major | Shared path-keyed verification default across machines was not surfaced in the UI | upheld | Resolved with intent finding above: Spec §2.5 displays shared-scope notice naming other machines sharing the path |
| mechanics | minor | Settings poll started before a verification save could clobber the radio after the save completed | upheld | Spec §2.5 now requires a monotonic `writeGen` counter discarding polls spanning a write |
| mechanics | minor | Mockups showed a project-wide Runs on Windows switch below Keys vs real per-tool WSL eligibility control | upheld | Spec §3 explicitly states existing per-tool `Runs on Windows` control and WSL eligibility rules govern |
| mechanics | minor | Targeted validation omitted `machine/test/name-guard.test.js` and Firefox spec list requirement for phone overflow | upheld | Spec §7 adds `machine/test/name-guard.test.js` and requires phone overflow coverage in a `viewer/test/firefox-specs.js` spec |
| mechanics | minor | Check once built: delayed Project tools read/save `finally` handlers mutating next mount's controls | check-once-built | Added to Check Once Built #1 and added `!destroyed` + scoped `.pt` root guard in Spec §3 |

### Round 2 — 2026-11-28

**Lanes:** pending launch.

**Changed since Round 1:**
- Spec §2.2: preserve exact stored path strings without trailing-slash trimming; reconcile `saved_dirs` on every `/settings` poll; re-run discovery on `default_project_folder` change and retry failed machine discovery on a 30s backoff; show needs count on All projects row.
- Spec §2.5: display shared-scope notice when multiple machines share `selected.path`; lock exact hint and carried-over legend copy; add monotonic `writeGen` poll guard; keep Project tools mounted (hide/show tab panels) across Work ↔ Settings on the same project.
- Spec §2.6: align phone breakpoint to `<= 600px` matching `views.css:99` and the mockups.
- Spec §3: clarify per-tool `Runs on Windows` WSL rules govern over mockup placeholder; scope DOM queries to mount's `.pt` root and guard `applyLock`/`finally` on `!destroyed`.
- Spec §7: add `node --test machine/test/name-guard.test.js` and require phone overflow test in a `viewer/test/firefox-specs.js` spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-28: Created PLAN.md after mapper completed `docs/plans/projects-page/MAP.md` (`5b085e49`) and Collin confirmed `IDEA.md` (`fa442ccc`).
- 2026-11-28: Settled Q1–Q3 and agreed mockups (Q4); finalized Spec and moved status to `ready-for-review`.
- 2026-11-28: Triaged Round 1 (11 upheld, 1 check-once-built); updated Spec and prepared Round 2.
