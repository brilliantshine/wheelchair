# Map: restart-live-lead

Checked against: `6fc1699d72b8e42e85d09eb05460b6cb9bb76ccc` (`origin/main`).
Files covered: `viewer/pages/thread.js`, `viewer/pages/assistant-popup.js`, `viewer/app/routes.js`, `viewer/app/hub.js`, `viewer/app/threads.js`, `viewer/app/sessions.js`, `viewer/app/balancer.js`, `viewer/app/settings.js`, `viewer/app/handoff.js`, `viewer/app/cards.js`, `viewer/app/assistant.js`, `viewer/app/project-lead.js`, `machine/service.js`.

## Flow

```text
thread page (#head or #dead)
  -> POST /threads/:id/restart
       -> assistant.guard -> hub.withCoordinatedThread -> threads.restartLead
            -> eligibility checks (projectAdmission, not frozen, package member, !liveLead)
            -> [if live restart: stopManagedSession -> DELETE /v1/sessions/:name -> kill tmux]
            -> balancer.choose (pinned provider for ordinary; ladder for special)
            -> startSession -> POST /v1/sessions (reuses thread.worktree & thread.branch)
                 | fail -> appends failed session; !liveLead() triggers #dead Restart lead
                 v ok / waiting
            -> sweep endedLeads queues (drop context) -> prepend [wc:context restart] -> deliver
```

1. **Thread-page controls**: `renderDead()` (`viewer/pages/thread.js:1144-1166`) shows `#dead` ("The lead has stopped." + `Restart lead` button) only when `!t.archived && !frozen() && (leads().length > 0 || t.imported || t.assistant || shownError) && !liveLead()`. When a lead is live (`liveLead()` at `viewer/pages/thread.js:328`), `#dead` is hidden and `renderHead()` (`viewer/pages/thread.js:465-594`) has no Restart lead control. Ordinary header actions in `renderHead()` use `headControl(..., key)`, `sigs.head = headSignature()` (`viewer/pages/thread.js:451, 470, 2503-2506`), inline confirmation flags (`archiveAsk`, `exportAsk` at `viewer/pages/thread.js:555-581`), and `#head-menu` / `#head-menu-toggle` below `900px` (`viewer/pages/thread.js:452-463, 587`).
2. **Hub route & locking**: `POST /threads/:id/restart` (`viewer/app/routes.js:1244-1246`) passes `assistant.guard(hub, id)` (`viewer/app/routes.js:57`, `viewer/app/assistant.js:20-25`) and calls `hub.restartLead(id)` (`viewer/app/hub.js:375-389`), which runs inside `withCoordinatedThread(id, ...)` (`viewer/app/hub.js:365-374`: acquires coordinator lock if `package_of`, then `withThread(id, ...)`). `hub.restartLead` also calls `projectLead.recordStart` to clear or update `thread.lead_start_error` (`viewer/app/project-lead.js:200-208`).
3. **Eligibility rules** (`viewer/app/threads.js:296-305`):
   - `assistant.guard` (`viewer/app/assistant.js:20-25`) / `projectLead.guard` (`viewer/app/project-lead.js:60-68, 414-425`) refuses `404` if assistant/project leads are off, `409` if disconnected/removing, `422` if multi-repo project deleted.
   - `settings.projectAdmission` (`viewer/app/settings.js:541-547`) refuses `409` if the project is being removed or disconnected.
   - `handoff.refuseFrozen` (`viewer/app/handoff.js:125-128`) refuses `409` if `handed_off` or an unfinished `handoff_op` exists.
   - `assertPackageMemberStartAllowed` (`viewer/app/threads.js:185-196`) refuses `409`/`422`/`403` for archived, stopped, or unlinked package members.
   - **Archived gap**: `threads.js:299` only refuses `thread.archived` when `by === 'assistant' || thread.package_of`; direct `POST /threads/:id/restart` on an ordinary archived thread is currently only prevented by the UI hiding `#dead`.
   - **Live-lead refusal**: `threads.js:302-305` throws `409 lead is still live` if any lead session has `live === true`.
4. **Placement rules** (`viewer/app/balancer.js:13, 129-215`, `viewer/app/sessions.js:393-448`):
   - Ordinary threads (`!thread.assistant && !thread.project_lead`) pin to `thread.provider` (`isPinnedThreadLead`, `balancer.js:13, 150-153`). If that provider is disabled in `settings.harnesses`, `choose()` returns `{ wait }` (`balancer.js:153`). Assistants and project leads re-evaluate their `provider_orders` ladder on each start (`balancer.js:12, 152`).
   - `usage.rank` selects an account with room; if none is available or the slot is not configured, `startSession` creates a `status: 'waiting', live: true` session (`sessions.js:394-411`) retried by `retryWaiting` (`sessions.js:1248-1272`).
   - Codex preflight runs `POST /v1/preflight` with one fallback (`sessions.js:418-445`); `sessions.js:460-461` checks `/v1/status` (`409 machine service out of date`).
5. **Managed stop & in-flight turn handling** (`viewer/app/sessions.js:1108-1128`, `machine/service.js:1798-1823`):
   - `stopManagedSession` skips the machine call if `target.status === 'waiting'`; otherwise it sends `DELETE /v1/sessions/:name`.
   - On the machine, `stop(name)` (`machine/service.js:1798-1823`) calls `clearSubmitState(name)` (clears `submitQueues`, `submitting`, `idleSince`, `pendingPastes`, `readyChecks`, `acceptedSubmits`, stops compaction watcher; `machine/service.js:1367-1370`), `abortToolRuns(name)`, `removeMcpConfig(name)`, and `tmux(['kill-session', '-t', name])` (without checking exit status or `liveTmux()`), then marks `status = 'stopped'`.
   - If `this.sessions[name]` is missing on the machine (`managed()`, `machine/service.js:696-700`), `DELETE` throws `404` and `stopManagedSession` fails without marking `target.live = false`. If `session.end_reason` was already set, `stop()` delegates to `stopFatal()` (`machine/service.js:1371-1392`), which checks `liveTmux()` and returns `202 { pending: true }` if tmux cannot be confirmed dead; `stopManagedSession` returns `{ pending: true }` early (`sessions.js:1113`).
   - On the hub, `stopManagedSession` sets `ended_at`, calls `endTurn` (closes `turns` and `steps`; `sessions.js:82-90`), sets `live = false, status = 'stopped', compacting = false`, calls `refreshProjectTools` and `quiet.reset`, and saves. Note: `stopManagedSession` does not clear `target.switching` (unlike `pollDead` at `sessions.js:1235`).
   - In-flight turns: `leadWorking()` (`viewer/pages/thread.js:338`) checks `s.live && s.ready && s.turn_ended === false`. Killing tmux terminates the CLI process mid-turn; any late hook/event for the stopped session is still accepted by `sessions.event` (`sessions.js:834-998`), though `deliver()` ignores `!target.live` (`sessions.js:668-670`).
6. **Queue & worktree preservation**:
   - **Worktree**: `machine/service.js:1812-1820` only removes worktrees for `role === 'verifier' && created_worktree`. Lead worktrees (`thread.worktree`, `thread.branch`, `thread.multi_repo`) stay on disk and are reused via `worktree: thread.worktree, branch: thread.branch` (`threads.js:359-362`, `machine/service.js:743-753, 829-855`).
   - **Queue**: After `startSession` succeeds (including `status: 'waiting'`), `threads.js:363-371, 381-386` sweeps queues from all `endedLeads` (`role === 'lead' && !live`), drops `source === 'context'` (and `source === 'card'` / `auto_group === true` for special threads), moves them to `lead.queue`, prepends `[wc:context restart]` via `hub.enqueue(..., first = true)`, and marks open `'Sessions ended'` / `"The lead's turn failed"` `needs` cards answered (`threads.js:378-380`).
7. **Concurrent/stale requests & stopped-lead recovery**:
   - `hub.withThread` (`hub.js:184-193`) serializes per-thread operations, and `pollDead` re-confirms `/v1/sessions` under `withThread` (`sessions.js:1217-1224`). However, two concurrent or stale live-restart requests from separate tabs execute sequentially; without checking the target lead session name, the second would restart the newly started lead.
   - If the old lead was stopped and `startSession` then throws, `startSession` (`sessions.js:530-541`) appends a `status: 'failed', live: false` session with `queue: []` (earlier queued messages stay on the stopped lead until a later `restartLead` sweeps all `endedLeads`; `waitingEntries()` at `thread.js:322-326` still shows them). Because `!liveLead()` is now true, `renderDead()` (`thread.js:1144-1166`) automatically surfaces `#dead` with `Restart lead` for recovery.
8. **Other agents in the thread**:
   - Stopping a lead leaves child sessions (`sub-lead`, `worker`, `mapper`, `designer`, `reviewer`, `verifier`, `researcher`) running. `stopSession` (`sessions.js:1098-1101`) allows the new lead to stop any non-lead session with `started_by` or sessions started by an earlier lead.
   - **Routing gap**: `cards.js:396-410` (`message` and `result` cards) and `sessions.js:606-612` (`deliverReport` for `reviewer` and `verifier`) still queue onto `session.started_by` (the stopped lead) rather than redirecting to the new live lead (only `researcher` in `deliverReport` redirects to the latest live session of the starter's role). Items queued on the stopped lead sit there until another `restartLead`.
9. **Special assistant / project-lead surfaces & scope decisions**:
   - `special(t)` (`thread.js:298`, `assistant.js:7`) is `true` for `assistant` and `project_lead`. `renderHead()` suppresses all ordinary header actions when `special(t)` is true (`thread.js:478-593`), and `assistant-popup.js:399-411` only shows `Restart` when `!live`.
   - **Scope decisions to flag**:
     - Should the thread-page live `Restart lead` control be ordinary-threads-only (`!special(t)`) or also shown on `assistant` / `project_lead` thread pages (and/or `assistant-popup.js`)?
     - Should `threads.restartLead` explicitly refuse `thread.archived` for all callers?
     - Should live restart be gated by an expected live lead name (or confirmation) to prevent stale/concurrent double-restarts?

## Relevant isolated tests

- `viewer/test/app-threads.spec.js:865-892` (dead lead `#dead` Restart lead, error banner, archive)
- `viewer/test/app-ui.spec.js:168-194` (header actions, desktop/phone layout)
- `viewer/test/app-hub.test.js:693, 726, 1570, 2071, 2371` (`POST /threads/:id/restart`, queue, context, worktree)
- `viewer/test/app-handoff-restart.test.js:57-244` (imported restart, kill, queue preservation, failed start recovery)
- `viewer/test/app-lead-messages.test.js:171` (queue delivery across restart)
- `viewer/test/project-lead.test.js:158-245, 1857-2176` (`POST /threads/:id/restart`, `lead_start_error`, waiting/failed recovery)
- `viewer/test/assistant.test.js:44, 493, 661, 943` (assistant restart, guard 404 when off)
- `viewer/test/app-packages.test.js:377, 623, 1080` (package member restart eligibility)
- `viewer/test/app-remove-project.test.js:185, 209` (project admission 409)
- `viewer/test/lifecycle.test.js` and `machine/test/service.test.js` (stop/start/worktree reuse)

## What I did not look at

- Exact CSS rules in `viewer/pages/thread.css` for `#head` button spacing/overflow, `viewer/pages/agents.js`, and `wc.js` CLI argument parsing beyond the grep hits.
