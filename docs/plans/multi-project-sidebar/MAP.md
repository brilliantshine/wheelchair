# Map: navigation across active projects

Checked against: `origin/main` `dd3d427cbc46686ad6ccddab3a0798de1ff63bb4` (worktree HEAD `125a94a967b8b8c758139a204fa379bad7990d7e`). Prior maps `docs/maps/app-threads-list.md`, `docs/maps/thread-sidebar-collapse.md`, and `docs/maps/package-portability-and-views.md` have drifted significantly since their checked commits, so all claims below are re-verified from current source.

## Flow

```text
GET /threads?view=list + /project-lead + /multi-repo-projects (every 5s)
  -> floor archived receipts -> split assistant / ordinary / project_lead
  -> filter by archived toggle + board lane visibility (or search tokens)
  -> group by [machine_key, normPath(project)]
  -> sort groups (working first -> user_at/created_at or label)
  -> rebuild #list DOM (assistant -> notices -> project groups)
       -> group heading (collapsible)
       -> project lead row (if leadsOn, !showArchived, eligible)
       -> ordinary rows + expanded package-group (all items in roadmap order)
```

## Shared thread list (desktop and narrow screens)

- Both `viewer/pages/threads.html:18-32` (`.shell.on-index.no-side`) and `viewer/pages/thread.html:87-105` (`.shell.on-thread`) render the same `.col-list` markup (`#list-head`, `#list-controls` with `#list-search` and `#list-sort`, `#list-error`, `#list`, `#empty`, `#show-archived`) and load `viewer/pages/threads.js`.
- Shared list styles live in `viewer/pages/app.css:118-198,381-416` and package/conversation styles in `viewer/pages/views.css:495-507`.
- **Desktop (`>= 900px`)**: sticky left column (`--list-track: clamp(240px, var(--list-w, 310px), 400px)`), resizable with `.col-list-resize` (`viewer/pages/app.css:119-135`, `viewer/pages/threads.js:488-502`). On thread detail, `#list-collapse` toggles `.list-collapsed` (`viewer/pages/thread/layout.js:124-135`, `viewer/pages/thread.css:670-684`), except on personal-assistant threads where `body.personal-assistant-thread` keeps the list open (`viewer/pages/thread/layout.js:124-127`, `viewer/pages/thread.css:729-731`).
- **Narrow (`< 900px`)**: single column (`viewer/pages/app.css:209-225`). On thread detail, `.col-list` is `display: none` and users go back to the Threads tab; on Threads, `.col-list` fills the viewport inline and `#show-archived` sticks to the bottom when active (`viewer/pages/app.css:217-218`).

## Project identity, naming, and ordering

- **Identity**: `listThreads` computes `machine_key` via `projectLead.machineKey(hub, registry, machine)` (`viewer/app/routes.js:1294-1297,1338`). The client groups by `projectKey(t) = JSON.stringify([t.machine_key || t.machine, normPath(t.project)])` (`viewer/pages/threads.js:90-91`). `projectLead.identity` uses the same `[key, normalizeProjectPath(projectPath)]` shape (`viewer/app/project-lead.js:16-20`).
- **Naming**: `projectName(t)` returns `base(t.project)` for folders or `savedGroup(t)?.name || t.multi_repo?.name || 'Multi-repo project'` for `multi:<id>` keys (`viewer/pages/threads.js:81-87`). When two shown groups share `projectName`, `where` becomes `shortHome(first.project)` (non-multi-repo) and `suffix` adds `' · ' + (first.machine_key || first.machine)` when machines differ (`viewer/pages/threads.js:306-320`).
- **Why projects jump around**: `ordered.sort` ranks groups by (`viewer/pages/threads.js:234-236,317,323-328`):
  1. `working` first whenever `sortMode === 'user'` (default), `!showArchived`, and `!hasSearch` — any mid-turn lead in a thread or package member hoists its whole project to the top.
  2. `Math.max(...members.map(metric))` descending for `user` (`user_at || created_at`) or `created` (`created_at`).
  3. Alphabetical `labelOrder` (primary only when `sortMode === 'project'`) and `key.localeCompare`.
- Within each group, rows sort by `workingFirst`, then `stubLast` (`!showArchived`), then timestamp desc, then `id` (`viewer/pages/threads.js:237-241`).

## Persisted state and current thread

- **`localStorage`**: `wheelchair.collapsedProjects` (synced across tabs via `storage`), `wheelchair.threadSort` (`'user' | 'created' | 'project'`, default `'user'`, synced via `storage`), `wheelchair.collapsedPackages` (**not** synced in the `storage` handler, `viewer/pages/threads.js:36-40,51-52,175`), `wheelchair.listWidth` (`viewer/pages/threads.js:488-502`), `wheelchair.listCollapsed` (`viewer/pages/thread/layout.js:124-132`).
- **`sessionStorage`** (tab-scoped): `wheelchair.threadSearch` (`viewer/pages/threads.js:16,28-32`), `wheelchair.showArchived` (`viewer/pages/threads.js:42-44,479`), `wheelchair.threadList` (cached list painted before first poll, `viewer/pages/threads.js:390-413,465`), `wheelchair.preview:<threadId>` (one-line reply preview, 60s TTL, `viewer/pages/threads.js:429-448`).
- **Current thread**: `currentId` from `?id=` (`viewer/pages/threads.js:45`) marks `.row.current` and `aria-current="page"` (`viewer/pages/threads.js:95,107`), and `isVisibleByBoard` retains it (or its package) even if its board lane is hidden (`viewer/pages/threads.js:232-233`).
- `render()` clears `listEl.textContent = ''` on every 5s poll (`viewer/pages/threads.js:244,565-566`), restoring focus only for `.group-toggle` (`viewer/pages/threads.js:225,383-386`). It does not auto-expand or scroll to the current thread's project.

## Search, archive, priority filters, assistant, and project leads

- **Search**: `#list-search` performs a client-side AND match across group label/name/path, title/slug, stage aliases, `needs you waiting`, `working`, `stub`/`ready`/`waiting`, `handed off`, and `archived` (`viewer/pages/threads.js:158-168,226-228,333-345`). While searching, collapsed projects and packages expand temporarily with disabled toggles (`viewer/pages/threads.js:171-174,348-353`).
- **Archive**: `#show-archived` partitions `ordinary` strictly by `!!t.archived === showArchived` (`viewer/pages/threads.js:237`) and hides Personal assistant, onboarding, revoke notices, and project leads (`viewer/pages/threads.js:229,246,259,332`).
- **Priority filters**: `boards.threadListVisibility` attaches `{ board_lane, show_in_threads }` from the project board's `visible_lanes` (`viewer/app/boards.js:92-106`). `isVisibleByBoard` honors `show_in_threads` except during search, Archived, `needsYouOf`, or for `currentId` (`viewer/pages/threads.js:232-233`).
- **Assistant & project leads**: Personal assistant (`t.assistant`) pins above all groups when `!showArchived` (`viewer/pages/threads.js:228-229,245`). `poll()` checks `GET /project-lead` for `leadsOn` and resolves retired leads and reconnected projects (`viewer/pages/threads.js:445-464`). Each eligible group renders a `.lead-row` under its heading; clicking posts `POST /project-leads` and opens the lead thread (`viewer/pages/threads.js:211-221,332,370-374`). Empty groups still appear when reconnected or when (without search) their lead `needsYouOf` (`viewer/pages/threads.js:289-299`).

## Package rows and the six-item Vivarium example

- **Source data**: `listThreads` sets `thread.package = { title, stopped_at, items: packages.itemStates(thread, byId).map(...) }` (`viewer/app/routes.js:1370`). `packages.itemStates` returns `{ item_id, title, scope, needs, thread_id, state, stage, waiting_on, owned }` with state precedence: `open` (unresolved ownership) -> `merged` -> `archived` -> `open` -> `away` -> `stopped` -> `waiting` -> `not_started` (`viewer/app/packages.js:48-67`).
- **Why Vivarium pushes Wheelchair below the fold**: `packageRow()` defaults every package to expanded and renders **every** item in roadmap order as a full-height `.row.package-member` with no status grouping or compaction (`viewer/pages/threads.js:178-184`). Only `.package-archived` lowers opacity to `0.55` (`viewer/pages/views.css:505`). `.package-count` shows only `merged + archived` as `"X of Y done"` (`viewer/pages/threads.js:176`), not active or waiting counts. So 2 merged/archived + 2 active + 2 waiting renders 6 stacked rows directly above Wheelchair's lead and package.
- **Cross-machine / cross-project cases**: members whose coordinator `t.package_of` is present in `threads` are hidden from top-level `ordinary` (`viewer/pages/threads.js:230`). When `!owned && item.thread && !item.archived`, `item.state` is `'away'` (`'On another machine'`, `viewer/pages/threads.js:148`). A member whose coordinator is absent from `threads` renders as a top-level ordinary row with a `'Part of <title> · on another machine'` badge (`viewer/pages/threads.js:126,230`).

## Attachment points and effect on scope

- **Stable project switcher**: attach inside `.col-list` between `#list-controls` and `#list` (`viewer/pages/threads.html:20-32`, `viewer/pages/thread.html:92-104`). `render()` already computes each active project's canonical `key`, `label`, `members`, `working`, and `record` (lead) (`viewer/pages/threads.js:306-328`). No new server route is needed to switch/filter active projects or stabilize project order independently of `working`/timestamp recency.
- **Compact package display**: attach inside `packageRow()` (`viewer/pages/threads.js:169-187`) and `.package-group`/`.package-members` (`viewer/pages/views.css:497-507`). `item.state`, `item.stage`, and `item.waiting_on` are already in `/threads?view=list` (`viewer/app/packages.js:65`), so surfacing active items and folding or summarizing merged/archived/waiting items needs only client-side changes.
- **Scope effect**: all goals in `IDEA.md` can be met within the shared thread list UI (`viewer/pages/threads.html`, `viewer/pages/thread.html`, `viewer/pages/threads.js`, `viewer/pages/app.css`, `viewer/pages/views.css`) with no hub API or package-workflow changes required.

## Existing coverage and smallest validation surfaces

- `viewer/test/app-threads.spec.js:1508-1850`: project collapse focus/attention/sync, search & temp expansion, package search, polling preserving search/focus, sort ordering & persistence, working-first hoist, desktop collapse & mobile fit, board lane visibility (`show_in_threads`), needs-you retention, assistant/lead dot colors.
- `viewer/test/app-packages.spec.js:13-293`: package group rendering, archived coordinator, `X of Y done` count, away members, reopened merged items.
- Neither spec is listed in `viewer/test/firefox-specs.js`.
- Node unit coverage for `itemStates` and package lifecycle: `viewer/test/app-packages.test.js`.
- Smallest credible validation: `npm --prefix viewer run test:browser -- app-threads.spec.js app-packages.spec.js` and `node test-support/code-checks.js`.

## Not checked

- `viewer/app/threads.js` `isUnlinkedPackageStub`, `viewer/app/status.js` `resolveThreadStatus` internals, and `viewer/pages/thread/pins.js` (in-thread roadmap strip).
- `viewer/app/chat.js`, `viewer/app/views.js`, `viewer/app/sessions.js`, and `viewer/app/API.md` (why `docs/maps/app-threads-list.md` was left un-bumped).
- Running the browser or Node test suites.
