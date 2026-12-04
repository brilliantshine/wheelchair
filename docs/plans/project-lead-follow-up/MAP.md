# Map: project lead follow-up

Checked against `6c9fd7601cd7a996c8312d9a0e710ab6be1c9177` (HEAD; `origin/main` is `13e338e36c82cd0005c24c3dcf784d66d41d3d9f`). Builds on [project-lead PLAN](../project-lead/PLAN.md#deferred) (D1–D11) and accounts for [project-lead-server-stalls](../project-lead-server-stalls/COMPLETION.md).

```text
project lead action -> assistant-actions -> [wc:assistant] / 'assistant' -> target thread & transcript
user message -> POST /messages -> live? -> enqueue (may be dead until 10s pollDead)
                               -> dead? -> projectLead.message -> restartLead -> in-memory startError
pop-up poll -> GET /chat -> waitingOf(sessions.queue) -> durable queued bubbles (D2 satisfied)
project lead read -> project-lead-actions -> exact PR URL & substring path filter -> async clean
```

## Status of D1–D11 against HEAD

| Item | Status | Evidence (`file:line`) |
|---|---|---|
| D1 (attribution) | Open | `viewer/app/project-lead-actions.js:141`, `viewer/app/assistant-actions.js:100,122,132,134,136`, `viewer/app/threads.js:301,449,622-623`, `connectors/hub-common.js:110,114-121`, `viewer/pages/thread.js:522,1221-1228,1291,1359,1362,1623`, `viewer/pages/assistant-popup.js:213,242,295` |
| D2 (pop-up backlog) | **Already satisfied** | `viewer/pages/assistant-popup.js:115-118,232-251`, `viewer/app/project-lead.js:121-150`, `viewer/app/sessions.js:221-224` |
| D3 (crash recovery) | Open (lines shifted) | `viewer/app/hub.js:117-118`, `viewer/app/routes.js:1145-1162`, `viewer/app/sessions.js:1080-1098,1112-1172,1200-1214`, `viewer/app/threads.js:272-361`, `viewer/app/project-lead.js:118-151` |
| D4 (Threads list styles) | Open | `viewer/pages/threads.js:178-196`, `viewer/pages/app.css:144-148,164,168,184-187`; `docs/plans/project-lead/graphs/mockup-threads-{phone,desktop}.html` |
| D5 (lead composer) | Open | `viewer/pages/thread.css:228,234,591-608`, `viewer/pages/thread.js:2478`; `mockup-thread-{phone,desktop}.html` |
| D6 (pop-up links/focus) | Open | `viewer/pages/app.css:84-85`, `viewer/pages/assistant-popup.js:496`, `viewer/pages/assistant-popup.css`; `mockup-popup-{lead,assistant}-{phone,desktop}.html` |
| D7 (Settings fold) | Open (lines shifted) | `viewer/pages/settings.js:1360-1361`; `mockup-settings-{phone,desktop}.html` |
| D8 (list preview) | Open (line shifted) | `viewer/pages/views.css:388`; `mockup-threads-desktop.html` |
| D9 (reply links) | Open | `viewer/pages/thread.css`, `viewer/pages/app.css`; `mockup-thread-{phone,desktop}.html` |
| D10 (PR link variants) | Open (refactored) | `viewer/app/project-lead-actions.js:9-17,34-36,47-52` |
| D11 (prefix paths) | Open (refactored) | `viewer/app/project-lead-actions.js:43-45,51`, `viewer/app/project-lead.js:10-19` |

## Key flows and constraints

- **Source attribution (D1):** `project-lead-actions.js:141` shares `assistant-actions.js:96-137`, which stamps `[wc:assistant]` on `start` (`:100`) and `message` (`:122`) and passes `'assistant'` to `restartLead` (`:132`), `archive` (`:134`), and `press` (`:136`). Both `threads.js:622-623` and `connectors/hub-common.js:114-121` (`renderTurn`) key off `[wc:assistant]` and `'assistant'`. Because `renderTurn` reads raw transcript text from disk, delivered turns need either a distinct marker (which also affects `protocol/app/cards.md:440`, `protocol/app/lead.md`, and `Take back` guards in `thread.js:1359` / `assistant-popup.js:242`) or transcript/queued-entry correlation.
- **Pop-up backlog vs failure visibility (D2, D3):** `assistant-popup.js:115-118,232-251` already renders durable `source === 'user'` entries from `thread.sessions` queues across live and ended leads, matching `thread.js:307-311,1337-1373` (D2 is done; only a reload test is missing). However, `startError` is only kept in client memory from `POST /messages` (`assistant-popup.js:535`, `thread.js:119`), so a reload or background recovery failure is not shown.
- **Crash window and single recovery (D3):** A message sent after a crash but before `hub.js:117`'s 10 s `pollDead` hits `routes.js:1150-1159` while `lead.live` is still `true` and queues onto the dead session. `pollDead` (`sessions.js:1134-1169`) marks the session ended under `hub.withThread`, adds a `'Sessions ended'` `needs` card (`:1088-1096`), and returns without restarting; `retryQueues` (`:1200-1214`) skips `!live` sessions. Calling `restartLead` (`threads.js:272-361`) inside `pollDead`'s `withThread` serializes with `POST /messages`, `POST /restart`, and `projectLead.requestAutoGroup` (`project-lead.js:178`), but needs a persisted one-attempt guard (cleared on new user message or manual Restart) and persisted failure text to avoid a 10 s restart loop or silent failure.
- **Styles, ownership, and accessibility (D4–D9):** `app.css` is shared across all threads/lists (`#list li.row`, `:focus-visible`), `thread.css` scopes `.assistant-thread` (`body.assistant-thread #composer`, `:591-608`) to both the assistant and project leads, and `views.css:388` styles both `.assistant-row` and `.lead-row`. Removing the `:focus-visible` ring on `.wc-asst-input` (`D6`) or link underlines (`D6`, `D9`) has accessibility impact unless replaced with an equivalent visible focus indicator (such as `.wc-asst-box:has(:focus-visible)`) and clear link affordance.
- **Filtering and project identity (D10, D11):** `project-lead-server-stalls` moved `containsOutside` into a pre-built closure with cooperative 10 ms `setImmediate` yields (`project-lead-actions.js:46-77`), but kept the exact-URL `containsTrimmedUrl` check (`:9-17`, missing `#issuecomment-...`, `/files`, and trailing `/` inside Markdown) and `source.project.includes(value)` (`:43-45`, dropping prefix sibling paths like `/x/other` when caller is `/x/other-local`). Project identity (`project-lead.js:10-19`) is `[machineKey, normalizeProjectPath(projectPath)]` (and `multi:<id>` for multi-repo).

## Existing tests and gaps

- **Node tests:** `viewer/test/project-lead.test.js` (identity, lifecycle, actions, redaction, `renderTurn` restart label at `:247-248`), `viewer/test/assistant.test.js`, `viewer/test/assistant-render.test.js` (`renderTurn` attribution).
- **Browser specs:** `viewer/test/app-project-lead.spec.js` (list pinning, pop-up switch, `startError` in both composers at `:276-328`), `viewer/test/app-assistant-popup.spec.js`.
- **Gaps:** No test for project-lead `[wc:project-lead]` / `'From your project lead'` attribution in `assistant-render.test.js`, `project-lead.test.js`, or UI; no pop-up reload test after failed start for D2; no `pollDead` single-attempt recovery + failure-persistence test for D3; no tests for PR URL variants (`D10`) or prefix project paths (`D11`).

## Division of work and open decisions

- **Natural split:** (1) D1 attribution (hub + `hub-common.js` + `thread.js` + `assistant-popup.js` + `protocol/app/` if adding a marker), (2) D3 crash recovery + persisted start error + D2 reload test, (3) D10–D11 filtering in `project-lead-actions.js`, (4) D4–D9 style/mockup reconciliation.
- **Open decisions:** Whether D1 uses a new `[wc:project-lead]` transcript marker (touching `protocol/app/cards.md` and `lead.md`) or keeps `[wc:assistant]` with metadata; and for each of D4–D9, whether to restyle the app or update the parent mockups.

Not checked: live provider runs, running the test suites, `docs/plans/project-lead/graphs/mockup-settings-{phone,desktop}.html` contents, or `viewer/test/app-threads.spec.js`.
