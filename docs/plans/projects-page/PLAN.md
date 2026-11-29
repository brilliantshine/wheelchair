---
slug: projects-page
status: done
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
| 12 | Use `'hub'` as the canonical request key for the local hub machine (while displaying its friendly hostname in UI labels); make `/settings.saved_dirs` authoritative for saved-directory membership/names; replace (not merge) per-machine discovery snapshots with sequence guards; disambiguate same-machine collisions with full exact paths | Fixes Round 2 review findings: ensures Project tools shared-tools lookup matches hub, prevents stale saved dirs or out-of-order discovery responses, and distinguishes `/repo` vs `/repo/` | review-round-2 |
| 13 | Lock project switching (sidebar rows and phone selector) while a Project tools save is in flight (`onBusyChange`), order `/settings` snapshots by `settings_revision`, and run discovery only for reachable machines | Fixes Round 3 review findings: preserves the old picker's save-lock so failed saves cannot silently drop edits, prevents out-of-order settings snapshots from re-triggering stale discovery, and aligns discovery with reachable machines | review-round-3 |
| 14 | Confirmed locking project switching (sidebar and phone selector) while a Project tools save is in progress, while keeping Work ↔ Settings switching open on the same project | Collin explicitly chose the save-lock behavior on the review fork | user |

## Spec

```mermaid
flowchart TD
  A["Open Projects (or old Features / Settings #tools link)"] --> B{"Project selected?"}
  B -- "All projects" --> C["Show combined Needs you and six stage columns"]
  B -- "Specific (machine, path)" --> D{"Active tab"}
  D -- "Work" --> E["Show project Needs you and six stage columns"]
  D -- "Settings" --> F["Verification default (path-keyed) and Project tools (bound to machine + path)"]
  F --> G{"Project tools save in flight?"}
  G -- "yes" --> H["Lock sidebar and phone project switcher until save finishes"]
  G -- "no" --> I["Switching Work/Settings keeps tools mounted; switching projects cleans up and remounts"]
```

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
   - When `settings.js` parses `#tools` (on initial load or `hashchange`), redirect the browser to `/wheelchair/app/projects?from=tools` via `window.location.replace('/wheelchair/app/projects?from=tools')` instead of falling back to `you`.
4. **New thread page links and copy (`viewer/pages/new.html`, `viewer/pages/new.js`):**
   - Update `viewer/pages/new.html:35` (currently `<a href="/wheelchair/app/settings#threads">Verification defaults in Settings</a>`) to `"Project verification settings"` pointing to `/wheelchair/app/projects`, and in `viewer/pages/new.js` update its `href` to `/wheelchair/app/projects?machine=<canonicalMachine>&project=<path>&tab=settings` whenever a machine and project are selected (falling back to `/wheelchair/app/projects` when none is selected).
   - Update `viewer/pages/new.html:42` (`"the thread gets a card on the Features board"`) to reference the **Projects** page (e.g. `"the thread gets a card on Projects"`).

### 2. Projects page (`viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css`)

1. **Page shell (`viewer/pages/projects.html`):**
   - Title: `Projects`.
   - `<header id="app-nav" data-current="projects"></header>`.
   - Loads `theme-palette.js`, `theme.js`, `background.css`, `background.js`, `app.css`, `views.css`, `settings.css` (or shared project-tools styles so `.pt` and `.seg-radio` match the mockups without duplicating CSS rules), `nav.js`, `project-tools.js`, and `projects.js`.
2. **Project discovery and identity (`(machine, exact path)`):**
   - **Canonical machine key:** Always map the local hub machine (the `/sessions` group with `group.hub === true`, or its hostname alias) to `'hub'` for project identity, URL `?machine=hub`, `/new-thread?machine=hub`, and `/project-tools/*` requests (so Project tools shared-tools forwarding matches `saved_dirs` entries keyed to `'hub'`). Display the hub's friendly hostname (from `/sessions`, falling back to `'hub'`) in UI badges/subtitles. Non-hub machines use their exact machine name from `/sessions`.
   - **Exact path preservation:** Keep exact stored paths verbatim (do **not** trim trailing slashes) for `(canonicalMachine, path)` identity, URL query parameters, `/project-tools/read`, and `PUT /settings/project-verification`, matching `viewer/pages/threads.js`, `viewer/pages/new.js`, and `viewer/app/settings.js`. Use `base(path)` (which splits on `'/'` and filters empty segments) only for display labels.
   - Build the project catalog from two data sources:
     - **Live 5-second poll** (via `window.wcPoller`): fetch `GET /features`, `GET /threads?view=list`, `GET /sessions`, and `GET /settings` on initial load; on subsequent 5-second ticks, poll `GET /features`, `GET /threads?view=list`, `GET /sessions`, and `GET /settings/revision`, fetching full `GET /settings` only when `rev.settings !== lastSettingsRev` (matching `viewer/pages/settings.js:197-215` so unchanged settings do not re-run model subprocesses). Track **per-endpoint** monotonic sequence counters (`featuresSeq`, `threadsSeq`, `sessionsSeq`), each compared against its own last accepted sequence so fast `/features` responses never drop slower `/sessions` responses. Distinguish a failed `/sessions` request (network error or non-2xx) from a successful empty array: on failure, retain the previous machine list and discovery cache unchanged and do **not** trigger the empty-list `'hub'` fallback. **Order `/settings` snapshots using `settings_revision`** (same monotonic `boot:seq` check as `viewer/pages/settings.js:155-167`) and discard any older snapshot before applying `saved_dirs`, `default_project_folder`, or `project_verification`. **The latest accepted `/settings.saved_dirs` snapshot is the sole authority for saved-directory membership and custom names** (normalized to canonical machine key `'hub'` for the hub machine; when multiple saved entries share the same `(canonicalMachine, path)`, the first entry's custom name wins, matching `viewer/pages/new.js:46`), so directories added or removed in another tab update immediately.
     - **Discovery fetch** (`GET /new-thread?machine=<canonicalMachine>`): run only for **reachable** machines (`group.reachable === true` in `/sessions`; fall back to `'hub'` only when `/sessions` succeeds with an empty list, never when machines are listed as `reachable: false` or when `/sessions` failed). Trigger on initial load, whenever the set of reachable machine names changes, whenever `settings.default_project_folder` changes on an accepted `/settings` snapshot, and on a gentle 60-second periodic refresh for reachable machines (so newly cloned or moved repos appear without reload). Maintain a per-machine monotonic `discoverySeq` counter; on response, ignore stale responses where `seq !== latestSeq[machine]`, and **replace** (never merge) that machine's cached `found` and `previous` lists (do not cache `saved` from `/new-thread`; `/settings.saved_dirs` owns saved entries). When a machine becomes unreachable, increment its `discoverySeq` (invalidating any in-flight discovery) and clear its discovery-only `found`/`previous` cache while retaining any entries known from threads or `settings.saved_dirs`. If a reachable machine's `/new-thread` request fails or returns `found_error`, keep its existing thread/`saved_dirs` entries, do not block the rest of the page, and retry discovery for that failed machine on a 30-second backoff during poll ticks while it remains reachable until it succeeds.
   - Deduplicate entries by `(canonicalMachine, path)`.
   - Compute `active` feature count (non-`done` features matching `(canonicalMachine, path)`) and `needs` count (items in `features.needs` whose thread matches `(canonicalMachine, path)`) per project by joining against `/threads` by thread ID. If a newly created feature or Needs you item arrives before its matching `/threads` summary, keep it visible in **All projects** and recompute project assignments and counts whenever either `/features` or `/threads` advances.
   - **Disambiguation (both sidebar and phone selector):** Show each project's folder basename (`base(path)`), or its saved-dir custom name if different. When two entries share the same display label:
     - If they are on different machines, display the machine display name beside/under the label.
     - If they are on the same machine with different exact paths (including trailing-slash variants such as `/repo` vs `/repo/`), display the **full exact `path`** verbatim so every colliding row is visibly distinct in both the desktop sidebar and the phone selector.
   - **Sidebar ordering:**
     - **All projects** button at the top, showing total active features count and, when total needs > 0, `· N need(s) you` in the warning color (matching the mockup and individual project rows).
     - Individual projects below, sorted deterministically by display name (case-insensitive), then machine key, then full exact path. Each row shows active count and, when `needs > 0`, `· N need(s) you` in the warning color.
     - **Machines** section below the divider, unchanged from Features (each machine links to `/wheelchair/app/agents`, showing hub pill or session count / unreachable).
3. **URL state and selection:**
   - Read initial selection from query parameters: `?machine=<m>&project=<path>&tab=work|settings` (plus optional `?from=tools` from the Settings `#tools` redirect).
   - **Alias resolution before mounting Project tools:** When an initial deep link specifies a non-`'hub'` `?machine=` parameter, wait for the first `/sessions` response (or its failure) to resolve any hub-hostname alias to `'hub'` before mounting `ProjectTools.render()`, so Project tools never mounts under the raw hostname and never gets torn down once the alias resolves.
   - When `machine` and `project` are absent (or empty), **All projects** is selected. If `?from=tools` is present, show a small dismissible one-line notice (`"Project tools moved here — pick a project and open its Settings tab."`) and strip `from=tools` from the URL via `history.replaceState`.
   - When a specific project is selected, default `tab` to `work` unless `tab=settings` is specified.
   - Updating selection or tab updates the URL with `history.replaceState` so reload and bookmarks stay on the same project and tab.
   - If the URL names a `(machine, path)` not yet in the discovered catalog (for example before discovery completes), or if a live catalog refresh drops the currently selected `(canonicalMachine, path)` (such as a transient machine disconnect or a saved-directory removal in another tab), **never** auto-fallback to **All projects**: keep that `(canonicalMachine, path)` selected (synthesizing a catalog entry for it when non-empty) and keep its mounted Project tools panel intact until the user explicitly switches away.
4. **All projects view:**
   - Displays no **Work / Settings** tab bar.
   - Shows the **Needs you** section (hidden when empty) and the six stage columns (**Idea**, **Planning**, **Review**, **Building**, **Verifying**, **Done** — with the existing `DONE_SHOWN = 3` collapse/expand toggle) across all projects, matching the existing Features view behavior.
5. **Selected project view — header and tabs:**
   - Project header displays the project name, its full exact path, and machine display badge.
   - Tab bar (`role="tablist"`) with two tabs (`role="tab"`, `aria-selected`): **Work** and **Settings**.
   - **Work tab (`role="tabpanel"`):**
     - Shows **Needs you** filtered to threads matching the selected `(canonicalMachine, path)` (hidden when empty).
     - Shows the six stage columns filtered to features matching the selected `(canonicalMachine, path)`.
     - Shows the empty state when the selected project has no features yet.
   - **Settings tab (`role="tabpanel"`):**
     - **Verification default** section:
       - Heading `Verification default` (`h2`), hint text `"Choose the default for new threads in this project. You can override it for a thread."` (authoritative copy), and `Full` / `Quick` / `Skip` segmented radio (`role="radiogroup"`, `role="radio"`, `aria-checked`), plus the three-line legend carried over from `viewer/pages/settings.js:1411` (`Full · Existing verification and post-done check`, `Quick · One verifier checks build, tests and the main request; no post-done check`, `Skip · No verification or post-done check`).
       - **Shared-scope notice:** Because `project_verification` is keyed by path (Decision 5), whenever more than one machine in the project catalog has an entry with the same `selected.path`, render a clear note under the control naming the other machine(s) (e.g. `"Shared with <other machines> (same path)."`), so changing the default never silently surprises the user on another machine.
       - Saves via `PUT /settings/project-verification` with `{ project: selected.path, verification }`, using a serialized per-path save queue with inline status (`Saved` / error message) and rollback of `aria-checked` on failure.
       - Track both `inFlightVerificationWrites` (active write count) and a monotonic `writeGen` counter incremented before and after every `PUT /settings/project-verification` request (matching `viewer/pages/settings.js:124-137`): skip reconciling `project_verification` from an accepted `/settings` poll whenever `inFlightVerificationWrites > 0` or `writeGen !== pollStartGen`, while still reconciling `saved_dirs` and `default_project_folder`.
     - **Project tools** section:
       - Mounts `window.ProjectTools.render(host, { machine: selected.machine, path: selected.path, onBusyChange })` where `selected.machine` is the canonical machine key (`'hub'` for the local hub).
       - **Save lock:** While `onBusyChange(true)` is active (a Project tools save or key write is in flight), disable project switching in both the desktop sidebar project buttons (including All projects) and the phone project selector (and ignore programmatic click/change handlers) so a failed save or PR recovery link is never silently discarded by switching away, matching the old picker's lock (`viewer/pages/project-tools.js:164-175`). Re-enable as soon as `onBusyChange(false)` fires. Switching between **Work** and **Settings** on the same project remains allowed because the host stays mounted.
       - **Preserving drafts across Work ↔ Settings:** For the **same** selected `(canonicalMachine, path)`, keep the Project tools host mounted and toggle visibility via `hidden` on the Work and Settings tab panels so switching between Work and Settings never discards open tool forms, unsaved drafts, or in-flight saves.
       - Do **not** unmount/remount on 5-second background polls while the same `(canonicalMachine, path)` stays selected.
       - Call the returned `destroy()` cleanup and unmount only when switching to a **different** `(canonicalMachine, path)` or to **All projects** (when not save-locked).
6. **Responsive and phone layout:**
   - **601–899px:** Preserve the existing `viewer/pages/views.css:99-105` stacked layout where the sidebar remains visible (moved below the main content at `<= 899px`) and the compact phone selector stays hidden.
   - **`<= 600px` (phone):** Matches `mockup-projects-settings-phone.html`: hide the left sidebar and render a compact project selector bar at the top of the main column (allowing switching between **All projects** and any project in the catalog, with exact-path disambiguation on same-machine collisions, disabled while Project tools save-lock is active), followed by the **Work / Settings** tabs (when a project is selected) and stacked content with no horizontal overflow.

### 3. Bound mode in `viewer/pages/project-tools.js`

1. Update `window.ProjectTools.render(container, options)` to accept an optional `options` object `{ machine, path, onBusyChange }`:
   - When `options?.machine` and `options?.path` are provided (**bound mode**):
     - Render an `h2` (`Project tools`) and short lede (without the "Pick a project..." sentence), omit `.pt-picker` (no Machine or Project `<select>`), and initialize `state.machine = options.machine` and `state.path = options.path`.
     - Skip `loadPicker()` and call `readProject()` immediately.
     - When `readProject()` fails in bound mode, render a **Retry** button beside/under the error in the status or view area that re-runs `readProject()` for the same `(machine, path)`.
     - Guard `applyLock()` so it only touches `machineSel`/`projectSel` when those elements exist and `destroyed` is false.
   - Call `options?.onBusyChange?.(Boolean(state.busy))` whenever `state.busy` changes (and pass `false` on `destroy()`), so the hosting Projects page locks project switching while a save/write is in flight.
   - Keep the existing per-tool `Runs on Windows` control and WSL eligibility rules (`windowsEligible` on eligible HTTP tools only); the decorative switch shown below Keys in the mockups is illustrative only and does not replace the real per-tool control.
   - Return a cleanup handle `{ destroy() }` from `render()` that sets `destroyed = true`, calls `options?.onBusyChange?.(false)`, increments `state.gen` / `state.readSeq`, and clears `unityPollTimer` (if active). Guard `applyLock()`, `startLoad()`, `endLoad()`, and async `finally` blocks on `!destroyed` (and scope DOM queries to the mount's own `.pt` root element rather than `container`) so a delayed response from a destroyed mount never touches a subsequent mount's controls.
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
   - In `parseHash()` / `readHash()` (and `hashchange`), when the hash is `#tools`, redirect to `/wheelchair/app/projects?from=tools` via `window.location.replace('/wheelchair/app/projects?from=tools')` (matching §1.3 so Projects shows the one-line migration notice).

### 5. Non-goals

- Do not change the backend storage format for `project_verification` (stays path-keyed in `settings.json`) or the `/project-tools/*` machine-forwarding contract.
- Do not move project-scoped behavior templates or lessons out of Settings → Agent behavior, or Shared tools out of Settings → Shared tools.
- Do not change the Threads page or how individual threads override verification levels.

### 6. Documentation, protocol, and router updates

- **`viewer/app/API.md`:** Document `PUT /settings/project-verification` (`{ project, verification }`, valid levels `full | quick | skip`) and the `project_verification` field in `GET /settings`. Update both page route references (`/wheelchair/app/features` → `/wheelchair/app/projects`, noting `/wheelchair/app/features` redirects to `/wheelchair/app/projects`) and page-name prose references (such as `API.md:171` `"as on the Features page"` → `"as on the Projects page"`).
- **`viewer/AGENTS.md`:** Update the `pages/` and `pages/project-tools.js` entries so `projects.html`/`projects.js` replace `features.html`/`features.js`, `/wheelchair/app/features` is noted as redirecting to `/wheelchair/app/projects`, and `pages/project-tools.js` is owned by the Projects page's Settings tab rather than Settings.
- **`protocol/app/assistant.md`:** Update line 59 (`Project tools and Project keys: Settings → Project tools.`) to point to `Projects → <project> → Settings`.
- **`README.md`:** Update line 149 to describe **Projects** (each project's **Work** tab with features by stage and **Settings** tab for its verification default and Project tools, plus machines) and line 243 from **Features** to **Projects**.

### 7. Test updates and targeted validation commands

Update existing browser and Node tests that assert on the old Features page, Settings → Project tools, Settings → Threads → Verification defaults, or New thread's verification link, and add coverage for the new Projects page:
- Sidebar discovery + `(canonicalMachine, exact path)` disambiguation (including `'hub'` request key vs display name, `/repo` vs `/repo/` exact-path labels in both sidebar and phone selector, revision-ordered authoritative `/settings.saved_dirs` updates, reachable-only discovery with `default_project_folder` refresh and superseded-request rejection, and failed discovery retry).
- All projects vs selected project **Work / Settings** tabs (preserving open Project tools forms across Work ↔ Settings on the same project, preserving selection, URL, and an open Project tools form when a selected discovery-only project disappears and returns across catalog refreshes, and locking project switching while a Project tools save is in flight).
- Verification default saving inside Projects → Settings (including shared-scope hint when multiple machines share a path, and `inFlightVerificationWrites` + `writeGen` poll guard).
- Project tools bound mode without pickers inside Projects → Settings (including Retry on failed initial read).
- Phone layout (`<= 600px`) with no horizontal overflow — list `app-project-tools.spec.js` (and any spec containing the Projects phone overflow test, if not already listed) in `viewer/test/firefox-specs.js` so both Chromium and Firefox run the phone scroll/overflow coverage per `CONTRIBUTING.md`.
- Redirects from `/wheelchair/app/features` to `/wheelchair/app/projects` and from `/wheelchair/app/settings#tools` to `/wheelchair/app/projects?from=tools` (asserting the migration notice appears and `from=tools` is cleared), plus New thread's updated verification settings link and copy.

Targeted validation commands (no whole-suite or full-run commands here; the full run runs before push):

```bash
node --test machine/test/name-guard.test.js viewer/test/app-features.test.js viewer/test/app-settings.test.js viewer/test/app-verification-options.test.js viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-shared-tools-setting.test.js
npx --prefix viewer playwright test --config=viewer/playwright.config.js viewer/test/app-views.spec.js viewer/test/app-verification-options.spec.js viewer/test/app-project-tools.spec.js viewer/test/app-settings.spec.js viewer/test/app-ui.spec.js viewer/test/pages.spec.js viewer/test/theme-rendering.spec.js viewer/test/background-rendering.spec.js viewer/test/app-new-thread.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A mistyped or stale hand-edited deep-link URL (`?machine=X&project=/nonexistent`) synthesizes a catalog entry showing a Project tools read error with Retry until the user switches away | Rare path (`realism.md`): hand-edited/mistyped URLs are outside normal use; synthesizing entries for direct URLs and live refreshes protects real bookmarks and open drafts | review-round-5 |
| A hand-constructed hub-hostname deep link whose initial `/sessions` request fails before a user opens a Project tools draft and `/sessions` later recovers could remount under `'hub'` | Rare path (`realism.md`): app links always emit `?machine=hub`, so a raw-hostname link plus initial `/sessions` failure plus editing a draft before recovery requires three unlikely things together | review-round-6 |
| Another tab updating `project_verification` whose poll snapshot arrives during a sub-second window of a failing local verification save could advance `lastSettingsRev` while skipping verification reconciliation until the next settings change or reload | Rare path (`realism.md`): requires a concurrent cross-tab edit arriving inside the exact sub-second window of a failing local save | review-round-6 |
| `viewer/test/app-settings.spec.js:2045` (`a late reserved-provider read never undoes a balancing save`) timed out in Firefox under parallel load during merge verification | Unrelated pre-existing Firefox parallel-load flake (passed in isolation on `ea13d4ea` and passed in `full-run-merge1`; tracked in follow-up stub `c6db73dcfdf9`) | lead-check |
| `viewer/pages/project-tools.js` renders its existing Folder tools section above Tools on Projects → Settings | Pre-existing `project-tools.js` layout preserved per IDEA.md Not doing (do not change how Project tools works under the hood); passed dual-family build verification | lead-check |
| `viewer/pages/projects.js` Needs you cards use `item.title` as heading and `project / slug` as meta rather than mockup sample copy order | Carried over verbatim from `features.js:107-109` per Spec §2.4 (matching existing Features view behavior and `app-views.spec.js`); passed dual-family build verification | lead-check |
| Selecting a hostname-keyed hub project from the sidebar during an initial `/sessions` outage, opening Settings, and typing an unsaved Project tools draft before `/sessions` recovers remounts Project tools under `'hub'` | Rare path (`realism.md`): requires an initial `/sessions` outage plus typing an unsaved draft before recovery (same compound sequence as review-round-6 Accepted Risk #2) | verification-2 |
| Clicking Quick whose server write commits while the HTTP response drops on the wire, AND clicking Full inside the sub-second window while Quick is still in flight, skips the Full write so the next poll shows Quick | Rare path (`realism.md`): requires a server-committed dropped response coinciding with a rapid second click in the same sub-second window | verification-2 |
| Bound-mode Project tools lede keeps the Spec §3 `.mcp.json` sentence rather than the mockup's shorter illustrative copy, wrapping to two lines at 390px with no horizontal overflow | Matches Spec §3 ("short lede without the 'Pick a project...' sentence") and R1's 12px dim styling; two-line wrap at 390px is normal responsive wrapping with 0px overflow | verification-2 |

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

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §2.2: preserve exact stored path strings without trailing-slash trimming; reconcile `saved_dirs` on every `/settings` poll; re-run discovery on `default_project_folder` change and retry failed machine discovery on a 30s backoff; show needs count on All projects row.
- Spec §2.5: display shared-scope notice when multiple machines share `selected.path`; lock exact hint and carried-over legend copy; add monotonic `writeGen` poll guard; keep Project tools mounted (hide/show tab panels) across Work ↔ Settings on the same project.
- Spec §2.6: align phone breakpoint to `<= 600px` matching `views.css:99` and the mockups.
- Spec §3: clarify per-tool `Runs on Windows` WSL rules govern over mockup placeholder; scope DOM queries to mount's `.pt` root and guard `applyLock`/`finally` on `!destroyed`.
- Spec §7: add `node --test machine/test/name-guard.test.js` and require phone overflow test in a `viewer/test/firefox-specs.js` spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `viewer/pages/new.html:35` still links to `/wheelchair/app/settings#threads` ("Verification defaults in Settings") | upheld | Added Spec §1.4 repointing New thread's link to Projects Settings for the selected project |
| intent | minor | `protocol/app/assistant.md:59` still points Project tools and keys to `Settings → Project tools` | upheld | Added `protocol/app/assistant.md:59` update to Spec §6 |
| mechanics | major | `/settings.saved_dirs` and cached `/new-thread.saved` had split authority over saved directories | upheld | Spec §2.2 makes `/settings.saved_dirs` the sole authority for saved-directory membership and names |
| mechanics | major | Overlapping discovery responses when `default_project_folder` changes could restore old `found` entries | upheld | Spec §2.2 adds per-machine `discoverySeq` guard and replaces (never merges) `found`/`previous` |
| mechanics | major | Parent-path label cannot distinguish `/repo` from `/repo/` on the same machine | upheld | Spec §2.2 requires full exact `path` labels for same-machine collisions in both sidebar and phone selector |
| mechanics | major | Forwarding hub hostname instead of `'hub'` into Project tools breaks shared-tools filtering | upheld | Spec §2.2 & §3 mandate `'hub'` as canonical request key for the local hub machine while displaying its hostname in UI |
| mechanics | minor | `writeGen` alone allows a poll started and returned during an active write to repaint old verification value | upheld | Spec §2.5 adds `inFlightVerificationWrites > 0` check alongside `writeGen` while still reconciling `saved_dirs` and `default_project_folder` |
| mechanics | minor | Failed initial bound Project tools read had no Retry action | upheld | Spec §3 adds a Retry button on failed bound `readProject()` |
| mechanics | minor | 601–899px layout behavior in `views.css:99-105` was unspecified | upheld | Spec §2.6 explicitly preserves `views.css:99-105` stacked sidebar at 601–899px and switches to compact selector at `<= 600px` |
| mechanics | minor | Targeted Playwright command missed `--config=viewer/playwright.config.js` and skipped Firefox | upheld | Spec §7 passes `--config=viewer/playwright.config.js` |

### Round 3 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Spec §1.4: repoint `viewer/pages/new.html:35` / `new.js` verification link to `/wheelchair/app/projects` (and selected project's Settings tab).
- Spec §2.2: canonical `'hub'` machine request key vs friendly hostname display; `/settings.saved_dirs` sole authority for saved directories; per-machine `discoverySeq` replacing `found`/`previous`; full exact `path` disambiguation for same-machine collisions in both sidebar and phone selector.
- Spec §2.5: add `inFlightVerificationWrites > 0` alongside `writeGen` for `project_verification` poll guard.
- Spec §2.6: specify 601–899px stacked sidebar preservation vs `<= 600px` compact phone selector.
- Spec §3: add Retry button on failed bound `readProject()`.
- Spec §6: add `protocol/app/assistant.md:59` update.
- Spec §7: pass `--config=viewer/playwright.config.js` and include `viewer/test/app-new-thread.spec.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `viewer/pages/new.html:42` and `README.md:149, 243` still refer to the Features board/page | upheld | Added `new.html:42` update to Spec §1.4 and `README.md:149, 243` updates to Spec §6 |
| intent | minor | `viewer/app/API.md:171` still says `"as on the Features page"` | upheld | Widened Spec §6 `API.md` item to update page-name prose references as well as routes |
| mechanics | major | Switching projects during a Project tools save could silently discard unsaved edits if the save fails, whereas the old picker locked during saves | upheld | Added `onBusyChange` save-lock in Spec §2.5 and §3 disabling sidebar/phone project switching while a Project tools save is in flight |
| mechanics | minor | Out-of-order `/settings` responses could trigger discovery against an older `default_project_folder` | upheld | Added `settings_revision` ordering check in Spec §2.2 before applying settings or triggering discovery |
| mechanics | minor | Discovery targeted all `/sessions` machines rather than reachable ones only | upheld | Spec §2.2 limits discovery to reachable machines, invalidates in-flight discovery and clears discovery-only cache on disconnect |
| mechanics | minor | Migrated `app-project-tools.spec.js` phone scroll test was not listed in `viewer/test/firefox-specs.js` | upheld | Spec §7 adds `app-project-tools.spec.js` to `viewer/test/firefox-specs.js` |

### Round 4 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Spec §1.4: update `viewer/pages/new.html:42` copy from "Features board" to "Projects".
- Spec §2.2: order `/settings` snapshots by `settings_revision`; limit discovery to reachable machines, invalidating in-flight discovery and clearing discovery-only cache on disconnect.
- Spec §2.5 & §3: add `onBusyChange` save-lock disabling sidebar and phone project switching while a Project tools save is in flight (confirmed by user Decision #14).
- Spec §6: widen `API.md` update to page-name prose (`API.md:171`) and add `README.md:149, 243` updates.
- Spec §7: add `app-project-tools.spec.js` to `viewer/test/firefox-specs.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `README.md:149` plain rename omitted each project's Work/Settings tabs and per-project settings | upheld | Updated Spec §6 `README.md:149` item to describe Work and Settings tabs (verification default and Project tools) |
| mechanics | major | Live catalog refresh dropping the selected row (e.g. transient disconnect or saved-dir removal) could fall back to All projects and discard drafts or bypass save lock | upheld | Spec §2.3 explicitly forbids auto-fallback on catalog refresh, keeping the selected `(canonicalMachine, path)` and mounted Project tools panel until the user switches away |
| mechanics | minor | Overlapping `/sessions` polls could arrive out of order and undo a newer reconnect | upheld | Spec §2.2 adds monotonic `pollSeq` ordering for `/features`, `/threads`, and `/sessions` polls |
| mechanics | minor | `'hub'` discovery fallback could fire when `/sessions` lists all machines as `reachable: false` | upheld | Spec §2.2 restricts `'hub'` fallback to when `/sessions` returns an empty list |
| mechanics | minor | Discovered repos under an unchanged default folder had no refresh path without reload | upheld | Spec §2.2 adds a 60-second periodic discovery refresh for reachable machines |
| mechanics | minor | Multiple `saved_dirs` entries sharing `(machine, exact path)` needed a custom-name tie-break | upheld | Spec §2.2 specifies first matching entry wins, matching `viewer/pages/new.js:46` |

### Round 5 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Spec §2.2: add monotonic `pollSeq` ordering for `/features`/`/threads`/`/sessions`; restrict `'hub'` discovery fallback to empty `/sessions`; add 60s periodic discovery refresh for reachable machines; specify first-entry tie-break for duplicate `saved_dirs` on the same `(canonicalMachine, path)`.
- Spec §2.3: never auto-fallback to All projects when a live catalog refresh drops the selected `(canonicalMachine, path)`; keep the synthesized entry and mounted Project tools panel intact until the user switches away.
- Spec §6: widen `README.md:149` description to mention Work/Settings tabs and per-project settings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `/wheelchair/app/settings#tools` lands on All projects without telling the user Project tools moved into each project's Settings tab | upheld | Spec §1.3 & §2.3 redirect `#tools` to `/wheelchair/app/projects?from=tools` and show a dismissible one-line notice |
| intent | minor | Rare path: mistyped/stale URL bookmark synthesizes a nonexistent project entry showing a read error until switched away | accepted-risk | Recorded in Accepted Risks (rare path per `realism.md`) |
| mechanics | major | Shared `pollSeq` lets fast `/features` responses drop slower `/sessions` responses while an offline machine times out | upheld | Spec §2.2 specifies per-endpoint sequence counters (`featuresSeq`, `threadsSeq`, `sessionsSeq`) |
| mechanics | major | Hub-hostname deep link could mount Project tools under raw hostname before `/sessions` resolves it to `'hub'`, omitting shared tools and discarding drafts on remount | upheld | Spec §2.3 waits for initial `/sessions` response (or failure) to resolve hub-hostname alias before mounting `ProjectTools.render()` |
| mechanics | minor | Failed `/sessions` poll must not be treated as an empty array triggering cache clear and `'hub'` fallback | upheld | Spec §2.2 retains previous machine list and discovery cache on `/sessions` failure |
| mechanics | minor | Polling full `GET /settings` every 5s spawns model subprocesses; should poll `/settings/revision` first | upheld | Spec §2.2 polls `/settings/revision` every 5s and fetches full `GET /settings` only when `rev.settings` changes |
| mechanics | minor | Missing regression test for selected discovery-only project disappearing and returning while Project tools form is open | upheld | Added regression test case to Spec §7 |

### Round 6 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Spec §1.3 & §2.3: redirect `#tools` to `/wheelchair/app/projects?from=tools` with a dismissible one-line notice; wait for initial `/sessions` response (or failure) to resolve non-`'hub'` deep-link machine alias before mounting Project tools.
- Spec §2.2: use per-endpoint sequence counters (`featuresSeq`, `threadsSeq`, `sessionsSeq`); retain previous machine list on failed `/sessions`; poll `/settings/revision` every 5s and fetch full `GET /settings` only when revision changes.
- Spec §7: add regression test for a selected discovery-only project disappearing and returning while its Project tools form is open.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Spec §4.2 still redirected `#tools` to `/wheelchair/app/projects` without `?from=tools`, disagreeing with §1.3 | upheld | Updated §4.2 to redirect to `/wheelchair/app/projects?from=tools` |
| mechanics | major | Failed first `/sessions` on a hub-hostname deep link could mount Project tools under raw hostname and lose a draft when `/sessions` later recovers | accepted-risk | Rare path per `realism.md` (app links always emit `?machine=hub`; requires raw-hostname link + initial `/sessions` failure + editing draft before recovery); recorded in Accepted Risks |
| mechanics | major | Cross-tab verification change arriving during a failing local verification save could advance `lastSettingsRev` while skipping verification reconciliation | accepted-risk | Rare path per `realism.md` (requires cross-tab edit arriving inside the sub-second window of a failing local save); recorded in Accepted Risks |
| mechanics | minor | Spec §4.2 `#tools` redirect disagreed with §1.3 and §7 test should assert the migration notice | upheld | Aligned §4.2 to `?from=tools` and updated §7 test list |
| mechanics | minor | Unmatched `/features` items arriving before `/threads` need explicit All projects visibility and recomputation when either snapshot advances | upheld | Added join/recompute rule in Spec §2.2 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Add bound mode (`{ machine, path, onBusyChange }`), Retry on failed initial read, and `{ destroy() }` cleanup handle to Project tools (`tricky`) | `viewer/pages/project-tools.js` | claude / standard (`claude-sonnet-5-5`) | `wc-39c41c57c986-worker` | `node -c viewer/pages/project-tools.js && node --test viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js` | done |
| T2 | Add `/wheelchair/app/projects` route and `/wheelchair/app/features` redirect, update top nav, clean up global Settings (remove Verification defaults & Project tools, redirect `#tools`), and update New thread verification link/copy | `viewer/server.js`, `viewer/pages/nav.js`, `viewer/pages/settings.js`, `viewer/pages/settings.html`, `viewer/pages/new.html`, `viewer/pages/new.js` | claude / standard (`claude-sonnet-5-5`) | `wc-39c41c57c986-worker-2` | `node -c viewer/server.js && node -c viewer/pages/nav.js && node -c viewer/pages/settings.js && node -c viewer/pages/new.js && node --test viewer/test/app-features.test.js viewer/test/app-settings.test.js viewer/test/app-verification-options.test.js viewer/test/app-shared-tools-setting.test.js` | done |
| T3 | Build the Projects page (`projects.html`, `projects.js`, `views.css`) matching the three approved mockups and remove superseded `features.html`/`features.js` (`tricky`) | `viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/views.css`, `viewer/pages/features.html`, `viewer/pages/features.js` | claude / standard (`claude-sonnet-5-5`) | `wc-39c41c57c986-worker-3` | `node -c viewer/pages/projects.js` | done |
| T4 | Update docs, protocol, and router (`API.md`, `viewer/AGENTS.md`, `protocol/app/assistant.md`, `README.md`) per Spec §6 | `viewer/app/API.md`, `viewer/AGENTS.md`, `protocol/app/assistant.md`, `README.md` | gpt / light (`gpt-6-luna`) | `wc-39c41c57c986-worker-4` | `node --test machine/test/name-guard.test.js` | done |
| T5 | Update existing tests, add new Projects page Playwright coverage (including phone overflow in Firefox), and capture built screenshots | `viewer/test/firefox-specs.js`, `viewer/test/app-views.spec.js`, `viewer/test/app-verification-options.spec.js`, `viewer/test/app-project-tools.spec.js`, `viewer/test/app-settings.spec.js`, `viewer/test/app-ui.spec.js`, `viewer/test/pages.spec.js`, `viewer/test/theme-rendering.spec.js`, `viewer/test/background-rendering.spec.js`, `viewer/test/app-new-thread.spec.js` | gpt / standard (`gpt-6.1-terra`, effort: high — retry 3: Secure cookie header fix in redirect test) | `wc-39c41c57c986-worker-7` | Spec §7 Node + Playwright commands | done |

## Log

- 2026-11-28: Created PLAN.md after mapper completed `docs/plans/projects-page/MAP.md` (`5b085e49`) and Collin confirmed `IDEA.md` (`fa442ccc`).
- 2026-11-28: Settled Q1–Q3 and agreed mockups (Q4); finalized Spec and moved status to `ready-for-review`.
- 2026-11-28: Triaged Round 1 (11 upheld, 1 check-once-built); updated Spec and prepared Round 2.
- 2026-11-28: Triaged Round 2 (10 upheld); updated Spec and prepared Round 3.
- 2026-11-28: Triaged Round 3 (6 upheld, 1 major); applied all fixes and paused at 3-round review budget with a `needs` card for Collin.
- 2026-11-28: Collin confirmed save-lock behavior (Decision #14); triaged Rounds 4–6. Round 6 clean (3 minor fixed, 2 rare-path accepted-risk). Drew Spec Mermaid diagram, ran Ready check (`wc.js session list` ok, `codex/preflight.sh` ok: 30h remaining), set `status: approved`.
- 2026-11-28 — T4 accepted (band: scout): updated `viewer/app/API.md`, `viewer/AGENTS.md`, `protocol/app/assistant.md`, and `README.md` per Spec §6; `machine/test/name-guard.test.js` passed.
- 2026-11-28 — Choice: T1, project-tools.js Retry: not added on post-save reload failure (existing Reload button already re-reads while keeping save status); placed in view area under error and clears error before re-reading.
- 2026-11-28 — Choice: T1, project-tools.js destroy(): also cancels the pending Runs on Windows check timer and Unity sequence, and makes a second destroy() call a no-op.
- 2026-11-28 — Choice: T1, project-tools.js bound lede: kept the existing first sentence unchanged.
- 2026-11-28 — T1 accepted (band: self): bound mode, Retry, `onBusyChange`, and `destroy()` cleanup in `viewer/pages/project-tools.js`; syntax check and 27 project-tools unit tests passed.
- 2026-11-28 — Choice: T3, projects.js mount & tab behavior: Project tools mounts lazily on first Settings tab view (stays mounted across Work ↔ Settings); picking a different project opens its Work tab; a URL with only one of `machine` or `project` opens All projects; the move notice clears once a project is picked.
- 2026-11-28 — Choice: T3, projects.js catalog & aliases: assistant/project-lead threads do not create project rows; a thread stored as `'hub'` teaches its `machine_key` as a hub alias; project rows wait for first `/sessions` settle; verification radios stay disabled until `/settings` loads.
- 2026-11-28 — Choice: T3, projects.html & views.css layout: sidebar counts are bare numbers with warning needs suffix; selected-project stage cards omit folder prefix from slug line; machine display in header is dim text after path; phone selector is a native `<select>` overlaid on a mockup-styled bar; stage columns min-width 150px so 6 fit at 1280px.
- 2026-11-28 — T3 accepted (band: self): built `projects.html`, `projects.js`, `views.css` and removed `features.html`/`features.js`; `node -c` and mocked Chromium/Firefox checks passed.
- 2026-11-28 — Choice: T2, settings.js `#tools` redirect & cleanup: exact case-sensitive `#tools` match in `readHash()` returning `null` so nothing renders; kept Tool steps and merge/folder rows as two boxes; removed unused `VERIFICATION` list and `'tools'` from `UNTRACKED`.
- 2026-11-28 — Choice: T2, new.js verification link: no hub alias mapping needed because `/new-thread` already uses `'hub'`.
- 2026-11-28 — T2 accepted (band: scout): added `/wheelchair/app/projects` route and `/app/features` 302 redirect, renamed nav to Projects, removed Verification defaults & Project tools from Settings with `#tools` redirect, and updated New thread link/copy; syntax checks and 43 unit tests passed.
- 2026-11-28 — Choice: T5, test authoring (scout-listed; worker reported none): replaced `.pt-picker` loading-lock tests with bound-mode checks in `app-project-tools.spec.js`; tested save-lock resistance via synthetic DOM `click`/`change` dispatch; combined exact-path preservation into main verification save/reload test; used `waitForTimeout(5500)` for disconnect/reconnect poll ticks in `app-views.spec.js`; tested `saved_dirs` revision order via custom-name changes on `/repo`.
- 2026-11-28 — T5 accepted (band: bigger-scout): updated all affected browser specs, added Projects page coverage and `app-project-tools.spec.js` to `viewer/test/firefox-specs.js`, posted 3 built-vs-mockup `image` cards; both Spec §7 validation suites passed (72 Node tests + 669 Playwright tests across Chromium & Firefox).
- 2026-11-28 — Set `status: verifying`, wrote `COMPLETION.md`, starting verification attempt 1 (`claude` + `gpt` verifiers) and background `full-run.sh`.
- 2026-11-28 — Choice: R1, projects.js: removed unused `aliasUnchecked` flag; deferred hub-alias normalization while `busy` until next poll after save finishes.
- 2026-11-28 — R1 accepted (band: scout): fixed bound Project tools `.lede` 12px dim styling (`views.css`), canonical `'hub'` recovery in `settleAlias` (`projects.js`), and `lastSettingsRev` reconciliation after skipped/failed verification writes (`projects.js`).
- 2026-11-28 — Choice: R2, tests: used a saved project and failed Project tools read in `app-views.spec.js` to verify machine identity normalization without depending on tool contents; used controlled revision/settings routes in `app-verification-options.spec.js` for deterministic overlapping poll; dropped unused `testInfo` parameter in `background-settings-surfaces.spec.js`.
- 2026-11-28 — R2 accepted (band: scout): updated `background-settings-surfaces.spec.js` (replaced `tools` with `shared-tools`) and added regression tests for Gaps #3 and #4 (128 passed in Chromium & Firefox). Starting verification attempt 2 and `full-run.sh` on the remediated commit.
- 2026-11-28 — Verification attempt 2 passed on `ccfd9705`: Check Once Built #1 confirmed in Chromium & Firefox; all 4 Remediation 1 gaps verified; 3 rare-path/spec-copy items recorded in Accepted Risks (`verification-2`); all full-run failures confirmed pre-existing on `origin/main` (`5d097be2`) or unrelated `app-settings.spec.js` Firefox parallel-load flakes (passed standalone).
