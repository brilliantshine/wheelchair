# Map: project-lead-hand-thread

Checked against: `2265e1195339e4e425c2e4cf3ce7f60cf8015b8a` (origin/main and HEAD).
Related map updated: [project-lead-server-runtime.md](../../maps/project-lead-server-runtime.md). Existing maps `project-assistant-flow.md`, `personal-assistant-runtime.md`, `app-cards-security.md`, `app-thread-page.md`, `app-sessions.md`, `user-command-surfaces.md`, and `research-agent-runtime.md` are stale relative to `origin/main` and not relied on; all claims below were checked directly in source at HEAD.

```text
Collin in project-lead chat
  -> user message -> project-lead lead session (read-only sparse clone)
  -> wc.js project-lead <action> -> machine (/v1/agent/project-lead) -> hub (project-lead-actions.js)
  -> target thread (same project) -> [wc:project-lead] message / card press
       |
       v
target thread state change -> state.js deriveSourceFacts -> _project_follow_journal
  -> reconcileSource -> dest._project_follow_pending -> project-follow-delivery.js
  -> [wc:follow-update <id>] turn (currently READ-ONLY fenced!) -> hidden reply
```

---

## 1. Project lead runtime, CLI/tools, and protocol

- **Session setup & sandbox:** A project lead is a `role: 'lead'` session with `project_lead: true` and `prompt_role: 'project-lead'` (`machine/service.js:1998-1999,2178`). It runs in a read-only sparse clone (`~/.local/state/wheelchair/worktrees/<project>/project-lead-<id>`, excluding harness config dirs, push URL set to `no-push-from-project-lead`; `machine/lib/project-lead.js:6-38`) with `codex_mode: 'sandboxed'` (`viewer/app/sessions.js:869`, `machine/service.js:2163`).
- **Disabled tools & endpoints:** `machine/service.js:2613-2616` and `viewer/app/sessions.js:870` disable `.mcp.json` and `shared_tools` (`TOOL_ROLES`) for `project_lead`. `machine/service.js:7754` blocks every `/v1/agent/*` route except `/v1/agent/project-lead`, `/v1/agent/hooks`, and `/v1/agent/cards`.
- **CLI actions (`viewer/app/wc.js:155-245`):** Only `wc.js project-lead <action>` and `card.js` are allowed:
  - Read: `threads [--archived]`, `thread <id>`, `board`, `follows`, `follow-history [<thread>]`, `memory [--query] [--cursor]`, `refresh`.
  - Write: `start`, `message`, `press`, `restart`, `archive`, `board-group`, `board-move`, `save-idea`, `follow`, `unfollow`, `memory-save`, `memory-correct`, `consult-reply`.
  - Card posting (`viewer/app/cards.js:16,294`): restricted to `PROJECT_LEAD_CARDS = {question, needs, resolve, retract, file, image}`; `file`/`image` paths must be inside its own read-only folder (`machine/service.js:943-946`).
- **Protocol rules (`protocol/app/project-lead.md`):**
  - Only Collin's messages in the project-lead thread are instructions, with three hidden `[wc:from app]` exceptions: consultation (`[wc:consultation ...]`), saved-idea placement, and `[wc:follow-update <id>]` (`:7-9,81,84,138,151`).
  - `:78-79` explicitly forbids acting beyond what Collin asked or answering a lead's question without Collin's answer, and `:151-153` makes `[wc:follow-update <id>]` informational/read-only (never call state-changing actions, message other threads, or post cards during a follow-update turn).

---

## 2. Live thread updates & follow subscriptions (`project-lead-thread-updates`)

- **Subscription state (`viewer/app/project-follow.js`):** Stored on the project-lead thread under `_project_follows[sourceId]` (`thread_id`, `generation`, `status: 'active'|'paused'|'retired'`, `baseline_seq`, `observed_through_seq`, `recent_facts[]`, `truncated`), `_project_follow_pending`, and `_project_follow_ops` (`:632-780`). `protectDestinationState` (`:174-183`) prevents stale full thread saves from overwriting these fields unless `thread[ALLOW_FOLLOW_WRITE]` is set.
- **Event journal (`deriveSourceFacts`, `project-follow.js:245-382`):** Hooked into `state.js:521,556` on every thread save/update. Records durable facts into `source._project_follow_journal` for:
  - Completions (`done` card, merge evidence in `_completion_evidence`, `package_finished`/`package_stopped`: `:185-239`).
  - Needs/decisions from `collectNeeds(source)` (`viewer/app/status.js:7-22`: `question`, `needs`, `approval`, `reach`, `permit`, `command` in `waiting`/`starting`, `sudo` in `waiting`).
  - Lead blockers: `waiting` (`wait_provider`, `wait_models`, `wait_other`), `failed` (`failed_start`), `limited_until` (`usage_limit`) (`:338-378`).
  - **Not emitted today:** `check` cards, `post_verify` cards, `offer`/`idea`/`deferred` cards, `progress` updates, or ordinary lead chat replies.
- **Wakeup & delivery (`viewer/app/project-follow-delivery.js`):**
  - `afterThreadWrite` (`project-follow.js:1548`) schedules `reconcileSource` (`:1317`), which copies new facts into `dest._project_follow_pending` and schedules `project-follow-delivery.js:877`.
  - Delivery enqueues a private `{ source: 'follow_update', private: true }` entry (`:975-987`) and wakes the project lead as `[wc:follow-update <submitId>]\n[wc:from app]\n...` (`:128-140`).
  - **Crucial interaction for handing a thread:** Today, `deniesAuthority` (`:214-221`) / `isBoundUpdateSession` (`project-follow.js:1043`, `project-follow-delivery.js:223`) + `machine/service.js:7953` + `project-lead-actions.js:184-186` + `cards.js:309` make **all** write actions, thread messages, card presses, and card posts fail with `403 'follow update turns are read-only'` while a follow-update turn is active or unclosed! To let a project lead act on a live thread update (answer a question, press a card, or post an escalation card), that read-only fence would have to be scoped/relaxed for delegated threads or a separate turn/mechanism used.
- **Restart & recovery persistence:**
  - `reconcileAll` (`project-follow.js:1481`) re-syncs active/paused follows on hub startup via `thread_work` (`project_follow_reconcile`).
  - Unexpected dead project-lead recovery (`project-lead.js:303-361`) restarts the lead if there is an unattempted `user` message **or** `hasPendingFollowUpdates(thread, hub)` (`project-lead.js:323`).
  - Uncertain `[wc:follow-update]` delivery pauses chat with `_project_follow_recovery` and surfaces a "Resume chat" banner (`project-follow-recovery.js:146-175`, `routes.js:1580`).
- **Natural place for delegation state:** Parallel to `_project_follows[sourceId]` (protected via `protectDestinationState` / `ALLOW_FOLLOW_WRITE` and stripped from public chat via `follow-through-publication.js:13`), or as a delegation record on the project-lead thread / source thread, since follow subscriptions already track `generation`, `status`, `observed_through_seq`, and `recent_facts` per `(projectLead, sourceThread)`.

---

## 3. Complete gap audit: Collin vs Project Lead

### 3A. Card actions / presses
Collin uses `POST /threads/:id/cards/:cardId/press` (`routes.js:1511-1512` → `threads.press` at `threads.js:1157`) and `POST /threads/:id/cards/:cardId/dismiss` (`routes.js:1514-1515` → `threads.dismiss` at `threads.js:1412`).
Project lead uses `wc.js project-lead press <thread> <card> --action <action> [--value <text>]` (`wc.js:243` → `project-lead-actions.js:268-273` → `assistant-actions.js:157-158` → `threads.press(..., by='assistant', attribution='project-lead')`).

| Card kind | Collin's actions | Project lead status | Exact gate / gap (`file:line`) |
|---|---|---|---|
| `offer` | `picked` (`take it into planning`, `take it on as a package`, `keep talking first`) | **Works** | Same `packages.canConvert` (`422` at `threads.js:1357`) and unanswered checks (`422` at `:1335`). |
| `idea` | `removed` (bullet `×`) | **Works** | `value` must match `bullet.text` (`threads.js:1295`). |
| `deferred` | `removed` (bullet `×` when unlocked) | **Works** | `422 'this card is locked'` if `card.locked` (`threads.js:1296`). |
| `question` | `picked` (option label), `answered` (typed text) | **Works** | Refused if `card.mockups?.read_only` (`409` at `threads.js:1217`). |
| `approval` | `start-building`, `recheck`, `talk` | **Works** | `start-building` runs `readyCheck` (`threads.js:1310-1316`; returns `{ queued: false, ready }` if not ready) and `planning.bindPress` (`:1318`). |
| `needs` (lead) | `keep-going`, `talk` | **Works** | Marks answered & resolves (`threads.js:1383-1385`). |
| `needs` (system) | `stop-and-restart`, `dismiss`, Open terminal | **Fails / Missing** | `stop-and-restart` → `403 'Restart needs you'` (`threads.js:1173`). `dismiss` has **no CLI/hub action** (`wc.js:156`, `project-lead-actions.js:177`). |
| `done` | `start-thread` (follow-up row), PR link | **Fails (400)** | `threads.js:1343` checks `if (by \|\| card.kind !== 'done' ...)`; `assistant-actions.js:158` passes `by='assistant'`, so `start-thread` throws `400`. |
| `check` | `fix`, `leave` | **Works** | Requires `step.agent === 'broken'` and current completion (`threads.js:1275-1278`). |
| `post_verify` | `skip` | **Works** | Must be `state === 'running'` (`threads.js:1176-1191`). |
| `merged` | `keep`, Archive shortcut | **`keep` works** | Archive shortcut uses confirmed archive (gap in 3B). |
| `reach` | `picked` (`allow` / `don't allow`) | **Fails (403)** | `project-lead-actions.js:271` throws `403 'that needs you'`. |
| `permit` | `picked` (`allow` / `don't allow`) | **Fails (403)** | `project-lead-actions.js:271` throws `403 'that needs you'`. |
| `sudo` | Open to run, `decline`, `talk` | **Fails (403)** | Double-blocked: `project-lead-actions.js:271` & `threads.js:1218` (`403 'a root command needs you'`). |
| `command` | `run`, `decline`, `talk`, `stop` | **Fails (403)** | Double-blocked: `project-lead-actions.js:271` & `threads.js:1194` (`403 'a command to run needs you'`). |
| `private_secret` | Private entry, `decline`, `talk` | **Fails (403)** | `threads.js:1200` throws `403 'a private secret request needs you'` (even `decline` & `talk` blocked). |

### 3B. Thread lifecycle & settings actions
- **Opening an unopened stub:** Collin has `POST /threads/:id/open` (`routes.js:1546`, `threads.js:342`, supports `start_now`), `PUT /threads/:id/stub` (`routes.js:1542`), and `POST /threads/:id/stub-attachments` (`routes.js:1517`). Project lead has **none** of these (`wc.js:156`, `project-lead-actions.js:177`). (`restart` on a stub works accidentally via `threads.js:688`, bypassing `depends_on_parent` wait and `[wc:context stub]` `followThrough`).
- **Starting a thread:** `wc.js project-lead start` hardcodes `_initial_lane: 'up_next'` and lacks `verification`, `group`, `provider`/`quota_pool`, and `files` (`assistant-actions.js:111-116`). `save-idea` lacks `verification` and `files` (`project-lead-actions.js:242-254`).
- **Restarting / recovery / quota switch:** `wc.js project-lead restart` works for dead leads (`assistant-actions.js:143-148`), but lacks `quota_pool`/`provider` selection (`routes.js:1587`), `liveRestartLead` (`routes.js:1584-1585`), `retry-delivery` (`routes.js:1495`), and `project-lead-resume-chat` (`routes.js:1580`).
- **Verification level & settings:** Collin has `PUT /threads/:id/verification` (`routes.js:1231-1253`). Project lead has **no verification action**, and `settings`/`setting` returns `403 'only the personal assistant may do that'` (`assistant-actions.js:33`).
- **Archiving:** `wc.js project-lead archive` calls legacy `hub.archive(id, 'assistant')` (`assistant-actions.js:149-156`), which refuses with `409` on offline machines or unfinished work; only Collin can call `POST /threads/:id/archive-confirmed` (`routes.js:1592-1595`).
- **Board placement:** Project lead has `board`, `board-group`, `board-move`, `save-idea` (`project-lead-actions.js:223-255`), missing only `PUT /boards/lanes/:lane` visibility (`routes.js:132`).
- **Attaching / uploading files:** Collin has `POST /threads/:id/uploads` (`routes.js:304`) and `POST /threads/:id/stub-attachments` (`routes.js:1517`). Project lead can only read stub `attachments` (`assistant-actions.js:83-84,109`); it cannot upload or attach files to a thread.
- **Messaging & flow control:** `wc.js project-lead message` enforces a **20 messages/thread/hour** `PAIR_LIMIT` (`assistant-actions.js:126-129`, `422` until `source.user_at` advances) and refuses if no lead is live (`:136`, ignoring `live-restart` held input at `routes.js:1470`). No `send-now`, `take-back`, `typing`, `keys` (interrupt), `asides`, or `export`/handoff actions exist for project lead.
- **Pausing / stopping sessions:** Neither Collin nor project lead has a general per-session `/sessions/:name/stop` route in `routes.js` (Collin can only interrupt via `keys`, cancel asides, or archive/toggle Settings).

---

## 4. Visibility in thread UI and project-lead UI

- **In target ordinary threads:**
  - `assistant-actions.js:30,115,137` prefixes `[wc:project-lead] ` on started threads and messages; `threads.js:1169-1171` passes `attribution: 'project-lead'` and `[wc:project-lead] ` on card presses.
  - `connectors/hub-common.js:302-314` parses `[wc:project-lead] ` into `{ type: 'human', by: 'project-lead' }` and prefixes card bubbles with `Your project lead: ...`.
  - `viewer/pages/thread.js:2355-2370,2559-2562` renders a `From your project lead` tag (`span.by-assistant`) on both delivered and queued bubbles, blocks `take-back` on `[wc:project-lead]` entries (`:2728`), and renders `· by your project lead` on answered cards (`:3465`, including `check` cards at `:5504`).
  - `viewer/pages/assistant-popup.js:437,466-468,608` renders the same `From your project lead` tag and `· by your project lead` label.
- **In project-lead UI (`Followed threads`):**
  - Both `viewer/pages/thread.js:1126-1266,1433-1437` and `viewer/pages/assistant-popup.js:92-96,190-288` fetch `GET /threads/:id/project-lead-follows` (`routes.js:1570-1579`) and render a `Followed threads` dropdown with thread count and links (`/wheelchair/app/thread?id=...`).
  - Today this dropdown only shows `{ id, title }` (`routes.js:1577`); it has no delegation status, agreed-finish summary, or handoff/stop-delegation controls.
  - `[wc:follow-update <id>]` turns and replies are hidden from chat via `_follow_update_publications` (`viewer/app/chat.js:79,95-102`).

---

## 5. Dedicated helpers in project chat

- **Current state:** A project lead **cannot** start any helper or subagent sessions:
  - `machine/service.js:7754` blocks `/v1/agent/session` (`403 "a project lead can't do that"`).
  - `viewer/app/sessions.js:4061` blocks `thread.project_lead` in `sessionRequest` (`403 "a project lead can't do that"`), and `:4099` blocks `special(thread)` from `start` (`403 'the assistant starts threads, not helpers'`).
  - `ALLOWED_START` (`viewer/app/sessions.js:225-227`) only defines `lead` (`mapper`, `designer`, `reviewer`, `sub-lead`, `verifier`, `researcher`) and `sub-lead` (`worker`, `verifier`, `researcher`).
  - `viewer/app/sessions.js:4173` passes `{ worktree: thread.worktree, branch: thread.branch }` for `mapper`, `designer`, `reviewer`, `sub-lead`, and `researcher` — whereas a project lead has `worktree: null, branch: null` (`machine/service.js:2175`, `sessions.js:874`) and uses a `project_lead_folder` managed by `machine/lib/project-lead.js`.
  - Only the harness's own in-session `scout` is permitted (`protocol/app/project-lead.md:18-19`).

---

## Not checked

- Live runtime timing, production state, or executing any test suites (`project-lead.test.js`, `app-project-follow*.test.js`, `app-project-lead.spec.js`).
- Every connector's individual transcript parser beyond shared `connectors/hub-common.js`.
- `viewer/app/packages.js` coordinator mechanics in detail (beyond `threads.js` `press` / `openStub` interactions).
