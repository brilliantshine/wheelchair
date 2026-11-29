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
   - Resolve machine aliases consistently with `viewer/pages/threads.js`: map the hub machine's hostname alias (where `group.hub === true` in `/sessions`) to `'hub'` (or match the canonical machine name returned by `/new-thread` and `/sessions`), and normalize paths by trimming trailing slashes (except `'/'`).
   - Build the project catalog from two data sources:
     - **Live 5-second poll** (via `window.wcPoller`): `GET /features`, `GET /threads?view=list`, `GET /sessions`, and `GET /settings` (for `project_verification`, respecting in-flight saves so polling never overwrites an active save).
     - **Discovery fetch** (on initial load and whenever the set of reachable machine names from `/sessions` changes): call `GET /new-thread?machine=<m>` for each machine listed in `/sessions` (falling back to `'hub'` if `/sessions` has none). Merge `saved` (keeping custom `name` if provided), `found`, and `previous` paths for that machine. If `/new-thread` fails for an unreachable machine, keep any projects already known from threads or `settings.saved_dirs` for that machine and do not block the rest of the page.
   - Deduplicate entries by `(canonicalMachine, normalizedPath)`.
   - Compute `active` feature count (non-`done` features matching `(machine, path)`) and `needs` count (items in `features.needs` whose thread matches `(machine, path)`) per project.
   - **Disambiguation:** Show each project's folder basename (`base(path)`), or its saved-dir custom name if different. When two entries share the same display label:
     - If they are on different machines, display the machine name beside/under the label.
     - If they are on the same machine with different paths, display the parent path (or full path) to distinguish them.
   - **Sidebar ordering:**
     - **All projects** button at the top, showing total active features count.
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
       - Heading `Verification default` (`h2`), hint text (`Choose the default for new threads in this project. You can override it for a thread.`), and `Full` / `Quick` / `Skip` segmented radio (`role="radiogroup"`, `role="radio"`, `aria-checked`), plus the three-line legend (`Full`, `Quick`, `Skip`).
       - Saves via `PUT /settings/project-verification` with `{ project: selected.path, verification }`, using a serialized per-path save queue with inline status (`Saved` / error message) and rollback of `aria-checked` on failure.
       - Keeps the project's verification radio in sync with `/settings` polls when no save is in flight for that path.
     - **Project tools** section:
       - Mounts `window.ProjectTools.render(host, { machine: selected.machine, path: selected.path })`.
       - Does **not** unmount/remount on 5-second background polls while the same `(machine, path)` stays on the Settings tab (so in-progress edits, open tool forms, and status messages are never wiped by polling).
       - Calls the returned `destroy()` cleanup when switching projects, switching back to **Work** or **All projects**, or leaving the tab.
6. **Phone layout (`<= 899px`):**
   - Matches `mockup-projects-settings-phone.html`: renders a compact project selector bar at the top of the main column (allowing switching between **All projects** and any project in the catalog) so the user can pick projects on narrow screens without a wide left sidebar, followed by the **Work / Settings** tabs (when a project is selected) and stacked content with no horizontal overflow.

### 3. Bound mode in `viewer/pages/project-tools.js`

1. Update `window.ProjectTools.render(container, options)` to accept an optional `options` object `{ machine, path }`:
   - When `options?.machine` and `options?.path` are provided (**bound mode**):
     - Render an `h2` (`Project tools`) and short lede (without the "Pick a project..." sentence), omit `.pt-picker` (no Machine or Project `<select>`), and initialize `state.machine = options.machine` and `state.path = options.path`.
     - Skip `loadPicker()` and call `readProject()` immediately.
     - Guard `applyLock()` so it only touches `machineSel`/`projectSel` when those elements exist.
   - Return a cleanup handle `{ destroy() }` from `render()` that increments `state.gen` / `state.readSeq`, sets a `destroyed` flag so late async responses are ignored, and clears `unityPollTimer` (if active).
   - Keep the unbound call signature `render(container)` working safely if anything calls it directly in unit tests, or update tests accordingly.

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

Update existing browser and Node tests that assert on the old Features page, Settings → Project tools, or Settings → Threads → Verification defaults, and add coverage for the new Projects page (sidebar discovery + machine/path disambiguation, All projects vs selected project Work/Settings tabs, Verification default saving inside Projects → Settings, Project tools bound mode without pickers inside Projects → Settings, phone layout without horizontal overflow, and redirects from `/wheelchair/app/features` and `/wheelchair/app/settings#tools`).

Targeted validation commands (no whole-suite or full-run commands here; the full run runs before push):

```bash
node --test viewer/test/app-features.test.js viewer/test/app-settings.test.js viewer/test/app-verification-options.test.js viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-shared-tools-setting.test.js
npx --prefix viewer playwright test viewer/test/app-views.spec.js viewer/test/app-verification-options.spec.js viewer/test/app-project-tools.spec.js viewer/test/app-settings.spec.js viewer/test/app-ui.spec.js viewer/test/pages.spec.js viewer/test/theme-rendering.spec.js viewer/test/background-rendering.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** pending launch.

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

- 2026-11-28: Created PLAN.md after mapper completed `docs/plans/projects-page/MAP.md` (`5b085e49`) and Collin confirmed `IDEA.md` (`fa442ccc`).
- 2026-11-28: Settled Q1–Q3 and agreed mockups (Q4); finalized Spec and moved status to `ready-for-review`.
