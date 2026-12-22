# Map: Send now delivery

Checked against: `43ff7dd6a0daf6193ac13072a083ce24caee880d` (origin/main and worktree HEAD).
Files covered: `viewer/pages/thread.js`, `viewer/app/routes.js`, `viewer/app/hub.js`, `viewer/app/sessions.js`, `viewer/app/API.md`, `machine/API.md`, `machine/service.js`, `connectors/contract.js`, `connectors/index.js`, `connectors/README.md`, `connectors/{claude,codex,agy,kimi,pi}/machine.js`, `machine/test/agy-submit-recovery.test.js`, `machine/test/service-archive-and-journal.test.js`, `machine/test/service-core.test.js`, `machine/test/service-hooks-and-restart.test.js`, `machine/test/service-modes-and-accounts.test.js`, `machine/test/service-succession.test.js`, `machine/test/service-uploads-and-handoff.test.js`, `machine/test/service-worktrees.test.js`, `machine/test/connectors-contract.test.js`, `machine/test/name-guard.test.js`, `viewer/test/app-send-now.spec.js`, `docs/guide/assistant-and-project-lead.md`.

```text
user message -> lead queue -> Send now -> move selected message to front
  -> hub submit -> tmux bracketed paste + Enter -> acceptance result
  -> success: remove queue entry, mark busy, sent bubble -> transcript replaces bubble
  -> failure: retain entry at front -> retry after turn end
```

The thread matches pending bubbles to queued user text, displays Send now for a live, ready, unheld, unarchived lead when no restart blocks it, and posts the selected queue timestamp; successful sent bubbles remain until matching transcript counts advance (`viewer/pages/thread.js:1613`, `viewer/pages/thread.js:1627`, `viewer/pages/thread.js:1644`, `viewer/pages/thread.js:1693`). The route calls the hub under its thread lock; `sendNow` selects the latest live lead, rejects restart-blocked leads, moves the user item (preserving any leading `[wc:context restart]` on project leads), and calls `deliver(..., { midTurn: true })`, which bypasses the idle gate and managed-turn enrollment and clears `managed_turn_generation` (`viewer/app/routes.js:1223`, `viewer/app/hub.js:223`, `viewer/app/sessions.js:739`, `viewer/app/sessions.js:819`, `viewer/app/sessions.js:831`, `viewer/app/sessions.js:1051`).

`deliver` sends `{ text, submit_id, mid_turn: true }` via legacy `POST /v1/sessions/:name/submit` with no managed-turn recovery; its success resets `turn_ended` to false and `turn_started_at`, records `min_turn_end_seq` if returned, and appends `thread.sent` history (`viewer/app/sessions.js:852`, `viewer/app/sessions.js:886`, `viewer/app/sessions.js:996`, `viewer/app/sessions.js:1005`). Failure retains the item and records `delivery_error`; hub retry uses the normal idle gate (`viewer/app/sessions.js:931`, `viewer/app/sessions.js:739`, `viewer/app/sessions.js:1796`).

Machine serializes submits per session, checks readiness and compaction, and keeps up to 20 accepted IDs in memory (or persisted in `accepted_submits` for protected Codex leads) (`machine/service.js:177`, `machine/service.js:2180`, `machine/service.js:2229`, `machine/service.js:2233`). It loads a uniquely named tmux buffer, bracket-pastes, and sends Enter after settling; a failed Enter remembers the paste in `this.pendingPastes` (`machine/service.js:2270`, `machine/service.js:2278`).

Not checked: `connectors/agy/machine.js` submitCheck/idleTurnState line numbers, live CLI acceptance or custom keybindings, and `docs/guide/assistant-and-project-lead.md` at `43ff7dd6a0daf6193ac13072a083ce24caee880d`.
