# Map: restart-live-lead

Checked against: `6fc1699d72b8e42e85d09eb05460b6cb9bb76ccc` (`origin/main`).
Files covered: `viewer/pages/agents.js`, `viewer/pages/agents.html`, `viewer/pages/views.css`, `viewer/pages/thread.js`, `viewer/pages/assistant-popup.js`, `viewer/app/agents.js`, `viewer/app/routes.js`, `viewer/app/hub.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`, `viewer/app/balancer.js`, `viewer/app/settings.js`, `viewer/app/handoff.js`, `viewer/app/cards.js`, `viewer/app/assistant.js`, `viewer/app/project-lead.js`, `machine/service.js`, `viewer/test/helpers/app-views-setup.js`, `viewer/test/app-views.spec.js`, `viewer/test/app-agents.test.js`, `viewer/test/firefox-specs.js`.
Reused map: [app-agents-screen.md](../../maps/app-agents-screen.md) (updated to `6fc1699d72b8e42e85d09eb05460b6cb9bb76ccc`).

## Flow

```text
Agents page (#agents-side, selected live lead)
  -> POST /wheelchair/api/threads/:id/restart (with expected lead name if gated)
       -> assistant.guard -> hub.withCoordinatedThread -> threads.restartLead
            -> eligibility checks (projectAdmission, not frozen, package member, archived)
            -> [if live restart: stopManagedSession -> DELETE /v1/sessions/:name -> kill tmux]
            -> balancer.choose (pinned provider for ordinary; ladder for special)
            -> startSession -> POST /v1/sessions (reuses thread.worktree & thread.branch)
                 | fail -> appends failed session; #agents-side shows error; thread #dead offers recovery
                 v ok / waiting (201 publicSession(newLead))
            -> sweep endedLeads queues (drop context) -> prepend [wc:context restart] -> deliver
  -> Agents page updates ?agent=<newLead.name> + refresh()
       -> render() keeps lead selected in #agents-side and retargets open terminal
```

1. **Agents-page action placement (`viewer/pages/agents.js`, `viewer/pages/views.css`)**:
   - `#agents-side` (`agents.js:353-362`) renders the right-hand details panel whenever a managed node (`selected`) is picked via `?agent=<name>` (`agents.js:226`). Action buttons sit below `result_summary` and above `activityPanel(...)` (`agents.js:361`), laid out inline by `.agents-side button:not(.agents-back) { margin: 8px 8px 0 0; }` (`viewer/pages/views.css:377`).
   - Currently the only live action button in `#agents-side` is `Open terminal` (`if (selected.live && !lead.archived) side.append(button('Open terminal', () => openTerm(selected), 'primary'))`, `agents.js:361`), followed by `Read its brief` when `selected.has_brief`.
   - On phones (`< 900px`), `.agents-layout.has-agent .agents-side { display: block; }` (`views.css:395`) shows `#agents-side` when a node is selected (including clicking the lead box in the tree, which calls `go(lead.thread_id, node.name)` at `agents.js:280`). When only `?lead=<id>` is set without `?agent=`, `selected` is `null` and `#agents-side` shows `'Select an agent to see details.'` (`agents.js:361`).
   - `#error` (`viewer/pages/agents.html:24`) sits above `#agents`, but `refresh()` overwrites/hides it on every 5-second poll (`agents.js:367-368`), so a restart error needs its own inline or sticky error state in `#agents-side` (or outside `refresh()`'s clear).
2. **Distinguishing an actionable live lead from other nodes and stale records (`viewer/pages/agents.js`, `viewer/app/agents.js`)**:
   - **Lead vs non-lead**: `lead.session` is the root node (`agents.js:282`, `viewer/app/agents.js:77, 88, 143`). `selected === lead.session` (and `selected.role === 'lead'`) separates the lead from workers and other child sessions (`sub-lead`, `worker`, `mapper`, `designer`, `verifier`, `reviewer`, `researcher`).
   - **Non-session nodes**: Open asides (`kind === 'aside'`) are non-button boxes (`agents.js:277, 280`). Internal provider children (`kind === 'internal'`) set `selectedInternal` via `?internal=<key>` and render `internalDetails()` (`agents.js:95, 109-124, 225, 354-356`). Package items set `selectedPackage` via `selectedPackageItem` and render `renderPackageDetails()` (`agents.js:53-81, 227-229, 357-360`). In all three cases `selected` is `null` (`agents.js:226`).
   - **Live vs finished/archived**: `selected.live === true && !lead.archived` matches `Open terminal` (`agents.js:361`). `buildAgents` (`viewer/app/agents.js:129`) sets `node.state = !s.live || s.finished === true ? 'finished' : ...`, and `publicSession` (`viewer/app/sessions.js:250-255`) preserves `live`, `status`, `finished`, and `ended_at`.
   - **Stale records between polls**: `buildAgents` (`viewer/app/agents.js:75-78`) sorts `leads` by `created_at` descending and only puts `leads[0]` in `lead.session`, dropping older ended leads. However, `refresh()` runs every 5 seconds and defers `render()` while `active.size > 0` (`agents.js:19, 367-368`). A tab can therefore hold a stale `selected.name` if the lead was already replaced or stopped on the hub between polls.
   - **Fields missing from `GET /agents`**: `buildAgents` (`viewer/app/agents.js:143`) returns `{ ...(thread.package ? { package_items } : {}), ...(thread.archived ? { archived: true, archived_at, updated_at } : {}), thread_id, thread_title, lead_name, machine, project, stage, finished, finished_at?, question_paths, rounds, asides, counts, session, children }`. It includes `assistant`, `project_lead`, `package` coordinators, and `handed_off` threads, but does **not** currently expose `special` (`assistant` / `project_lead`) or `frozen` (`handed_off` / `handoff_op`) flags for the UI to gate or label restartability.
3. **Reselection and failure behavior after replacement (`viewer/pages/agents.js`)**:
   - **Reselection**: `POST /threads/:id/restart` (`viewer/app/routes.js:1244-1245`) returns `201` with `publicSession(newLead)` (whose `name` is e.g. `wc-<id>-lead-2` via `newSessionName` at `viewer/app/sessions.js:257-266`). Because `buildAgents` drops the old stopped lead from `lead.session`, leaving `?agent=<old-lead-name>` in the URL causes `nodes(lead.session).find(... n.name === u.searchParams.get('agent'))` (`agents.js:226`) to return `null` on the next `refresh()`: `#agents-side` reverts to `'Select an agent to see details.'` (`agents.js:361`), phone layout drops `has-agent` (`agents.js:231`), and an open terminal hits `!selected` and calls `closeTerm()` (`agents.js:230`) instead of `term.retarget(options(selected))`. Updating `?agent=<newLead.name>` (e.g. via `go(lead.thread_id, newLead.name)`) before/with `refresh()` keeps the new lead selected and retargets an open terminal once `newLead.live` is true.
   - **Failure behavior**: If `stopManagedSession` succeeds and `startSession` then throws, `startSession` (`sessions.js:530-541`) appends a `status: 'failed', live: false` lead session, and `hub.restartLead` (`viewer/app/hub.js:383-386`) calls `projectLead.recordStart(this, id, error)` and rethrows. `buildAgents` then surfaces that failed lead as `lead.session` (`live: false, state: 'finished'`). On the thread page, `!liveLead()` surfaces `#dead` with `Restart lead` for recovery (`viewer/pages/thread.js:1144-1166`); on the Agents page, `selected.live` becomes `false` so a live-only button disappears while `#error` would be cleared by `refresh()` unless kept in side-panel/sticky state.
4. **Hub route, locking & eligibility (`viewer/app/routes.js`, `viewer/app/hub.js`, `viewer/app/threads.js`)**:
   - `POST /threads/:id/restart` (`routes.js:1244-1246`) passes `assistant.guard(hub, id)` (`routes.js:57`, `assistant.js:20-25`) and calls `hub.restartLead(id)` (`hub.js:375-389`) inside `withCoordinatedThread(id, ...)` (`hub.js:365-374`: acquires coordinator lock if `package_of`, then `withThread(id, ...)`).
   - Eligibility checks (`threads.js:296-305`): `assistant.guard` / `projectLead.guard` (`404`/`409`/`422`), `settings.projectAdmission` (`409` if removing/disconnected), `handoff.refuseFrozen` (`409` if `handed_off` or `handoff_op`), `assertPackageMemberStartAllowed` (`409`/`422`/`403`).
   - **Archived gap**: `threads.js:299` only refuses `thread.archived` when `by === 'assistant' || thread.package_of`; direct `POST /threads/:id/restart` on an ordinary archived thread is not refused on the server.
   - **Live-lead refusal**: `threads.js:302-305` currently throws `409 lead is still live` if any lead session has `live === true`.
   - **Concurrent/stale requests**: `hub.withThread` serializes per-thread calls, so two tabs sending a live restart sequentially would restart the newly started lead unless the request carries/checks an expected lead session name (or `409`s on mismatch).
5. **Placement, managed stop, queue & worktree preservation (`viewer/app/balancer.js`, `viewer/app/sessions.js`, `machine/service.js`)**:
   - **Placement** (`balancer.js:13, 129-215`, `sessions.js:393-448`): Ordinary threads pin to `thread.provider` (returns `{ wait }` if disabled); assistants and project leads re-evaluate `provider_orders`. If no account has room, `startSession` creates `status: 'waiting', live: true` retried by `retryWaiting` (`sessions.js:1248-1272`). Codex preflight runs `POST /v1/preflight` with one fallback; `sessions.js:460-461` checks `/v1/status`.
   - **Managed stop** (`sessions.js:1108-1128`, `machine/service.js:1798-1823`): `stopManagedSession` skips the machine call if `target.status === 'waiting'`; otherwise it sends `DELETE /v1/sessions/:name`. Machine `stop(name)` calls `clearSubmitState(name)`, `abortToolRuns(name)`, `removeMcpConfig(name)`, and `tmux(['kill-session', '-t', name])` (without checking exit status or `liveTmux()`), then marks `status = 'stopped'`. Missing machine session throws `404` without clearing `target.live`; preset `end_reason` delegates to `stopFatal()` (`machine/service.js:1371-1392`) and may return `202 { pending: true }`. On the hub, `stopManagedSession` sets `ended_at`, calls `endTurn`, sets `live = false, status = 'stopped', compacting = false`, calls `refreshProjectTools` and `quiet.reset`, and saves (does not clear `target.switching`).
   - **Worktree & queue**: Lead worktrees (`thread.worktree`, `thread.branch`, `thread.multi_repo`) stay on disk and are reused (`threads.js:359-362`, `machine/service.js:1812-1820`). After `startSession` succeeds, `threads.js:363-386` sweeps queues from all `endedLeads`, drops `source === 'context'` (and `card`/`auto_group` for special threads), moves remaining items to `lead.queue`, prepends `[wc:context restart]` via `hub.enqueue(..., true)`, and marks open `'Sessions ended'` / `"The lead's turn failed"` `needs` cards answered.
   - **Child sessions & routing gap**: Stopping a lead leaves child sessions running (`stopSession` at `sessions.js:1098-1101` lets the new lead stop them). `cards.js:396-410` (`message`/`result`) and `sessions.js:606-612` (`deliverReport` for `reviewer`/`verifier`) still queue onto `session.started_by` (the stopped lead) rather than redirecting to the new live lead; queued items wait until another `restartLead`.
6. **Scope decisions to flag**:
   - Should live restart on the Agents page apply only to ordinary threads (`!special(t)`), or also to `assistant`, `project_lead`, and `package` coordinator leads (and if gated, should `buildAgents` expose `special` / `frozen`)?
   - Should `threads.restartLead` refuse `thread.archived` for all callers?
   - Should live restart require an expected live lead session name (or confirmation) to prevent stale-tab double-restarts?

## Relevant tests & browser fixtures

- `viewer/test/helpers/app-views-setup.js:11-112`: `setupViews()` starts an isolated viewer server (`startServer`), two fake machine services (`hub`, `node-2` via `startMachine()`), one dead machine (`node-3`), and `seedThreads()` creates 8 threads (`idea-one`..`merged-one`). `openPage(page, context, route)` signs in via token redirect.
- `viewer/test/app-views.spec.js:76-558`: Agents page Playwright specs (real seeded server tests at `76-299`, mocked `**/api/agents` tests at `385-558`). Listed in `viewer/test/firefox-specs.js:21`, so it runs in both Chromium and Firefox via `npm --prefix viewer run test:browser`.
- `viewer/test/app-agents.test.js`: Node tests for `buildAgents` (`viewer/app/agents.js`).
- `viewer/test/app-hub.test.js`, `viewer/test/app-handoff-restart.test.js`, `viewer/test/app-lead-messages.test.js`, `viewer/test/project-lead.test.js`, `viewer/test/assistant.test.js`, `viewer/test/app-packages.test.js`, `viewer/test/app-remove-project.test.js`, `viewer/test/lifecycle.test.js`, `machine/test/service.test.js`: backend restart, queue, worktree, and eligibility tests.

## What I did not look at

- Exact `GET /wheelchair/api/threads?view=list` payload fields in `viewer/app/views.js` (beyond `id`, `user_at`, `created_at` read in `agents.js:216`).
- `viewer/pages/thread.js` header/CSS rules in `viewer/pages/thread.css`, and `wc.js` CLI argument parsing.
- Running the Playwright or Node test suites.
