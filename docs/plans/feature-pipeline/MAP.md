# Map: feature-pipeline

Checked against: `2f5c3a72e00887103eeaaea7c4e256fc5612857c` (`origin/main`).

```text
GET /api/features + GET /api/threads?view=list (every 5s via wcPoller)
        |
        v
hub.features(): non-archived visible threads -> collectNeeds() -> resolveThreadStatus()
        |                                                                   |
        | (excludes special, unopened stubs, no-slug threads)               v
        |                                                       bucketed by stage key
        v
projects.js: filter by selected project -> paint('needs') + paint('stages')
        |
        +--> #needs.v-needs (hidden when empty)
        +--> .v-features -> .stages-scroll -> #groups.stages (9 stage sections)
                                                |
                                                +--> done / merged > 3: collapsed behind "Show all N"
```

## End-to-end flow

1. **Polling and data fetch**: On `/wheelchair/app/projects`, `loadFeatures()` (`GET /wheelchair/api/features`) and `loadThreads()` (`GET /wheelchair/api/threads?view=list`) run on load and every 5 seconds while the tab is visible via `window.wcPoller(tick, 5000)` (`viewer/pages/projects.js:957-980,1091-1098,1158-1162`; `viewer/pages/nav.js:6-15`). `ordered()` drops out-of-order responses per endpoint (`viewer/pages/projects.js:940-955`).
2. **Server-side filtering and grouping (`features(hub)`)**:
   - `viewer/app/routes.js:193-194` dispatches `GET /features` to `hub.features()` (`viewer/app/views.js:24-62`).
   - `views.js:40` takes visible threads (`viewer/app/assistant.js:9-19`) and excludes `thread.archived`.
   - `views.js:43-51` collects open `needs` (`viewer/app/status.js:6-20`) for all remaining threads, auto-discovers a single new `docs/plans/<slug>/` directory on local non-remote threads (`views.js:45-48`), and then excludes `special(thread)` (`assistant || project_lead`), unopened stubs (`thread.stub && !thread.sessions.length`), and threads without `thread.slug`.
   - For slugged feature threads, `views.js:52-55` reads `PLAN.md` `status:` (or `last_status`) via `currentStatus()` and calls `resolveThreadStatus(thread, planStatus)` (`viewer/app/status.js:83-112`), placing each row into `output[resolved.group || 'idea']`. Note: `status.js:88-90` returns `group: null` for `thread.package`, so a package thread with a `slug` falls back to `'idea'` in `views.js:54`.
3. **Stage order and status precedence**:
   - Client `STAGES` order in `viewer/pages/projects.js:8-18`: `idea` ("Idea"), `planning` ("Planning"), `review` ("Review"), `ready` ("Ready to build"), `building` ("Building"), `verifying` ("Verifying"), `verified` ("Verified"), `done` ("Done"), `merged` ("Merged") (9 stages). Note: `views.js:25-36` initializes its `output` object with `done` before `verified`, while `projects.js` renders in `STAGES` order.
   - `resolveThreadStatus()` (`viewer/app/status.js:96-109`) ranks: `activePostVerify` (`verifying`) > active progress card newer than `doneBoundary` > `isMerged` (`merged`) > `doneBoundary` (`done`) > `verified` progress card > `planStatus` (`done` -> `verifying` or `building`, `verifying`, `implementing`, `planning`, `approved` -> `ready`, `ready-for-review` -> `review`) > `thread.slug` (`idea`).
4. **Client filtering, visibility, and links**:
   - `renderWork(byId)` (`viewer/pages/projects.js:319-400`) filters both `features.needs` and `features[stage]` by `keep(id)`, which matches all threads on "All projects" or `threadKey(byId.get(id)) === selected` when a project is chosen (`viewer/pages/projects.js:320-321`).
   - Sidebar active counts sum all stages except `done` and `merged` (`viewer/pages/projects.js:188-196`).
   - Each card in `#groups` links to `/wheelchair/app/thread?id=<id>` (`threadHref(f.id)` at `viewer/pages/projects.js:301-304,338`), showing title (`t.title || f.slug`), status (`f.label || f.status || (waiting ? 'Waiting on you' : key)`, with `.warn` when in `needs`), and meta (`f.slug` for one project, `${folderName(f.project)} / ${f.slug}` for All projects) (`viewer/pages/projects.js:338-343,379-381`).
5. **Completed-work limits and expandable lists**:
   - Server-side: archived threads are excluded (`viewer/app/views.js:40`); all non-archived `done` and `merged` threads are returned.
   - Client-side: `done` and `merged` stages collapse to `DONE_SHOWN = 3` items when `!doneOpen[key]` (`viewer/pages/projects.js:20,69,374`), rendering a `Show all N` / `Show fewer` button (`viewer/pages/projects.js:386-395`). All other 7 stages render every item without a cap.
   - `paint('stages', [stages, doneOpen], ...)` (`viewer/pages/projects.js:230-236,363-398`) skips DOM work when `JSON.stringify([stages, doneOpen])` is unchanged, preserving `doneOpen` across 5s polls and project switches. When `stages` changes on a poll, `root.replaceChildren()` rebuilds `#groups` without restoring focus (unlike the `Show all` click handler at `projects.js:392` or `renderSideProjects` at `projects.js:242,261`).
6. **Neighboring Work sections and responsive layout**:
   - `#panel-work.proj-work` (`viewer/pages/projects.html:52-82`, `viewer/pages/views.css:60`) stacks three sections with `gap: 28px`: `#group-repos.mr-group` (multi-repo groups only, `projects.js:436-460`), `#needs.v-needs` (`needs-grid`, hidden when empty, `projects.js:346-361`), and `.v-features` (`.section-head`, `.stages-scroll > #groups.stages`, `#empty.v-empty`).
   - Desktop (`viewer/pages/views.css:45-48`): `.stages-scroll` has `overflow-x: auto`; `.stages` uses `grid-template-columns: repeat(6, minmax(150px, 1fr))` (`min-width: 950px`), which wraps the 9 stages into two rows (6 + 3) and keeps empty stages visible at `opacity: .6`.
   - Background-active desktop (`@media (min-width: 900px)` in `viewer/pages/background.css:19-25`): `.stages` overrides to `repeat(6, minmax(125px, 1fr))` (`min-width: 810px; align-items: stretch;`) and `.v-group` gets `min-height: 212px`, panel background, and border.
   - Narrow (`@media (max-width: 899px)` in `viewer/pages/views.css:186-198`): `.stages-scroll` becomes `overflow: visible`, `.stages` switches to 1 column (`minmax(0, 1fr); min-width: 0`), and `.v-group.empty { display: none; }` hides empty stages.

## Relevant tests and reusable patterns

- **Browser tests**: `viewer/test/app-views.spec.js:28-56` (stage grouping, canonical labels, no horizontal overflow), `viewer/test/app-ui.spec.js:640-686` (mobile stacking, desktop `Done` collapse), `viewer/test/background-rendering.spec.js:285-335` (background panels, `.stages-scroll`, `.v-group.empty` visibility). All three are on `viewer/test/firefox-specs.js`.
- **Node tests**: `viewer/test/app-hub.test.js:973-989` (`/features` grouping and `needs`), `viewer/test/app-status.test.js` (`resolveThreadStatus` precedence).
- **Reusable patterns**: `paint(name, shown, build)` (`viewer/pages/projects.js:230-236`), `window.wcPoller` (`viewer/pages/nav.js:6-15`), `renderSideProjects` focus restoration (`viewer/pages/projects.js:242,261`), and `project-board.js` `expanded` state and focus restoration (`viewer/pages/project-board.js:4,47-55`).
- **Targeted verification**:
  - `node --test viewer/test/app-status.test.js viewer/test/app-hub.test.js`
  - `npx --prefix viewer playwright test app-views.spec.js app-ui.spec.js background-rendering.spec.js`

## Not checked

- `viewer/pages/threads.js` and `viewer/pages/agents.js` stage rendering beyond existing maps.
- Non-feature sections of `viewer/pages/projects.js` (`Settings` tab controls, project removal, multi-repo sheet).
- Live execution of the test commands listed above.
