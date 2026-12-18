# Map: Project Lead server runtime

> Historical: covered files changed since the checked commit. Delegated follow turns and the current scheduling-related paths are rechecked in [project-lead-schedule MAP](../plans/project-lead-schedule/MAP.md); other claims below require rechecking. In particular, follow-update turns are no longer universally read-only.

Checked against: `2265e1195339e4e425c2e4cf3ce7f60cf8015b8a` (origin/main, also this checkout). Files covered: `viewer/app/project-lead-actions.js`, `viewer/app/project-lead-fence.js`, `viewer/app/project-lead-memory.js`, `viewer/app/project-follow.js`, `viewer/app/project-follow-delivery.js`, `viewer/app/project-follow-recovery.js`, `viewer/app/assistant-actions.js`, `viewer/app/views.js`, `viewer/app/state.js`, `viewer/app/routes.js`, `viewer/app/project-lead.js`, `viewer/app/hub.js`, `viewer/app/sessions.js`, `viewer/app/chat.js`, `viewer/app/threads.js`, `viewer/app/wc.js`, `machine/service.js`.

```text
Project Lead action -> action fence -> identify project & outside data -> action handler
  -> (read) listThreads / threadSnapshot -> clean outside refs -> response
  -> (write) reject if follow-update turn -> shared assistant / board / follow -> response
user message -> project-lead guard & dispatch lock -> queue -> start or restart -> wake
source thread write -> deriveSourceFacts -> reconcileSource -> pending queue -> [wc:follow-update]
```

The dispatcher authenticates the live project lead, checks `project_leads === 'on'` and multi-repo existence, routes `memory*` actions to `project-lead-memory.js`, and wraps all other actions in `project-lead-fence.js:9` (`withActionFence`, ordering against project removal before taking thread locks) (`viewer/app/project-lead-actions.js:47-60`). `projectPolicy` resolves the machine and normalized project path, builds an allowed set of same-project ordinary threads, and recursively cleans outside IDs, paths, session names, PR URLs and cross-project peer text; `reach` and `permit` cards become generic objects (`viewer/app/project-lead-actions.js:62-170`). During a `[wc:follow-update <id>]` turn, both `machine/service.js:7953` and `project-lead-actions.js:176-186` restrict the session to read-only actions (`threads`, `thread`, `board`, `follows`, `follow-history`).

`follow`, `unfollow`, `follows`, and `follow-history` manage same-project subscriptions in `project-follow.js` (`viewer/app/project-lead-actions.js:188-222`). `board`, `board-group`, `board-move`, and `save-idea` operate on the source project's Board, and `refresh` calls `/v1/project-lead/refresh` with a 100-second timeout (`viewer/app/project-lead-actions.js:223-265`). Remaining actions (`threads`, `thread`, `start`, `message`, `press`, `restart`, `archive`) delegate to `assistant-actions.js:27`, with `runPolicy` refusing `sudo`, `command`, `reach`, and `permit` card presses with `403 'that needs you'` (`viewer/app/project-lead-actions.js:268-274`).

Every thread save/update in `state.js:521,556` runs `deriveSourceFacts` (`viewer/app/project-follow.js:245-382`) to record completions, package finishes, open needs/decisions, and lead wait/failure/usage-limit blockers into `_project_follow_journal`, and `afterThreadWrite` (`:1548`) schedules `reconcileSource` (`:1317`). `protectDestinationState` (`:174`) preserves `_project_follows`, `_project_follow_pending`, and `_project_follow_ops` across stale full saves. `project-follow-delivery.js:877` drains pending facts one `[wc:follow-update <id>]` turn at a time, while `project-follow-recovery.js` handles uncertain delivery and `POST /threads/:id/project-lead-resume-chat` (`viewer/app/routes.js:1580`).

Opening a Project Lead serializes project changes (`project-lead.js:112`) and creates a thread without a session (`:119-152`). User messages (`routes.js:1451-1494`) guard the record, hold during follow-update recovery (`:1468-1469`), or enqueue and start/restart lazily (`project-lead.js:183-223`); unexpected-exit recovery only restarts when an unattempted `user` queue entry or pending follow update exists (`project-lead.js:303-361`). Project Lead sessions use `prompt_role: 'project-lead'`, `codex_mode: 'sandboxed'`, a read-only sparse clone (`machine/lib/project-lead.js:6-38`), and have `shared_tools`, `.mcp.json`, and `wc.js session` disabled (`machine/service.js:2613-2616,7754`, `viewer/app/sessions.js:870,4061`).

Not checked: live timings or production data, every connector transcript parser, and test execution results.
