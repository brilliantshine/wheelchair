# Map: lead account succession

Checked against: `2c7f972bc6543cdb5d6951e871f2490e1b1e45c9` (origin/main)
Files covered: `viewer/app/usage.js`, `viewer/app/usage-poll.js`, `viewer/app/balancer.js`, `viewer/app/settings.js`, `viewer/app/sessions.js`, `viewer/app/threads.js`, `viewer/app/cards.js`, `viewer/app/quiet.js`, `viewer/app/chat.js`, `viewer/app/documents.js`, `viewer/app/agents.js`, `viewer/app/hub.js`, `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/pages/agents.js`, `viewer/pages/views.css`, `connectors/hub-common.js`, `protocol/app/lead.md`.

```text
usage poll / live event -> usage.json -> balancer.choose / chooseSwitch
                                             |
live lead hits limit (liveSwitch) -----------+-> POST /v1/sessions/:name/switch -> same session, new account
                                             |
dead lead restarted (restartLead) -----------+-> new lead session -> [wc:context restart] + drained dead-lead queues
                                                                         |
                                                still-live children still route to old started_by
                                                Agents tree hides older leads and draws top-down only
```

## 1. Usage readings, placement, and eligibility

- **Room and thresholds**: `usage.hasRoom` (`viewer/app/usage.js:46-50`) requires `!account.paused`, `loggedIn === true`, no active `limited_until`, and both `five_hour.used` and `week.used` below `100 - settings.leave` (default `leave = 10` in `viewer/app/settings.js:102`). Spend-based providers (`capabilities.spend`) bypass window checks (`viewer/app/usage.js:47`). `usage.summary` (`viewer/app/usage.js:439-456`) computes `below_notify` against `settings.notify_below` (default `25`).
- **Ranking and selection**: `usage.rank` (`viewer/app/usage.js:417-438`) filters eligible accounts and orders them by `settings.within` (`soonest`, `spread`, or `one`).
- **Idle polling**: `usage-poll.pollIdle` (`viewer/app/usage-poll.js:14-59`), run every 60 seconds (`viewer/app/hub.js:135-136`), probes accounts with `capabilities.usageProbe` when stale (>= 9 minutes). `probeWhileLive` controls whether accounts with live sessions are probed and published (`viewer/app/usage-poll.js:31,42,52`).
- **Lead provider pinning**: `balancer.isPinnedThreadLead` (`viewer/app/balancer.js:13`) pins regular thread leads to `thread.provider` once set (`viewer/app/sessions.js:447`). On restart, `balancer.choose` (`viewer/app/balancer.js:151-153`) restricts candidates to `[thread.provider]`; if none has room, it returns `{ wait }` (`viewer/app/balancer.js:213-214`). `balancer.chooseSwitch` (`viewer/app/balancer.js:114-128`) also selects only within `target.provider` and checks `heldBack` (`viewer/app/balancer.js:111-113,118`).

## 2. Lead restart, live switch, and context assembly

Two distinct mechanisms exist today; neither creates a cross-session lead succession chain:

1. **In-place live account switch (`liveSwitch`)**:
   - Triggered only on `limit-hit` or `reading.limited_until > now` when `target.live && !target.switching && connectors.byProvider(target.provider)?.capabilities.liveSwitch` (`viewer/app/sessions.js:875-884`; `liveSwitch` is `true` only for `claude` and `codex` in `connectors/*/manifest.js`).
   - `requestSwitch` (`viewer/app/sessions.js:794-812`) posts to `/v1/sessions/:name/switch`, updates `target.account`, appends `{ from, to, at }` to `target.switches`, and on `ready` prepends `CARRY_ON` (`[wc:context switch] ...`, `viewer/app/sessions.js:789,920-923`). On failure (`switch-failed` or HTTP error), it restores `target.account` and `limited_until` (`viewer/app/sessions.js:790-793,809,911-917`).
   - This keeps the **same** session name and tmux session; it does not create a finished predecessor and a new successor node.
2. **Lead restart (`restartLead`)**:
   - `threads.restartLead` (`viewer/app/threads.js:296-388`), locked via `hub.withCoordinatedThread` (`viewer/app/hub.js:375-389`) and exposed at `POST /threads/:id/restart` (`viewer/app/routes.js:1235-1237`).
   - **Admission**: Refuses if any `role === 'lead'` session is `live` (`viewer/app/threads.js:302-305`, `409 lead is still live`), if archived for assistant/package (`:299`), if handed-off/frozen (`:300`), or if package member start is disallowed (`:301`). Checks `projectAdmission` (`:298`) and verifies `thread.worktree` still exists if `checkout_sha` is set (`:306-311`).
   - **Worktree and project documents**: Reuses `thread.worktree` and `thread.branch` (`viewer/app/threads.js:357-362`). `documents.list` / `eligible` (`viewer/app/documents.js:14-41`) read `MAP.md`, `IDEA.md`, and `PLAN.md` from `primaryRepo(thread).worktree/docs/plans/<thread.slug>/`, so a new lead on the same thread automatically shares the worktree and project documents.
   - **Thread history**: `chat.chatWithSnapshot` (`viewer/app/chat.js:149`) loads and merges transcripts from **all** `role === 'lead'` sessions on the thread. `[wc:context restart]` renders a `"Lead restarted"` context marker (`connectors/hub-common.js:116-120`), while `[wc:context switch]` hides the marker and shows only replies (`connectors/hub-common.js:106`).
   - **What `[wc:context restart]` preserves vs. drops**:
     - Preserves in its JSON payload (`viewer/app/threads.js:316-332`): `slug`, non-replaced `cards`, `pinned`, `card_kinds`, `stub_summary`, `recent_messages` (last 20 `user`/`card` entries from `thread.sent`), `cross_thread_messages` (last 20 `peer_log` entries), and `import` metadata.
     - Does **not** preserve: in-memory CLI conversation (the new session starts fresh), `app`/`session`/`result`/`context` messages in `recent_messages` (filtered out and capped at 20), `session.switches` / prior lead `account`, or explicit current-step/succession metadata.
     - `protocol/app/lead.md:104-106,1181-1219` instructs a restarted lead that plan files and cards are its only memory and to stop/discard non-researcher running children (including stopping running reviewers/designers and restarting rounds), which assumes the prior lead died unexpectedly rather than an orderly mid-work handoff.

## 3. Turn queues and routing from still-live child sessions

- `restartLead` drains `session.queue` from all `!session.live` leads (filtering out old `source === 'context'` entries) into the new lead's `queue` (`viewer/app/threads.js:363-386`).
- **Routing gap for still-live children**:
  - `cards.acceptCard` (`viewer/app/cards.js:395-411`) queues `message` cards to `card.to` and `result` cards to `session.started_by`.
  - `sessions.deliverReport` (`viewer/app/sessions.js:606-621`) reroutes `researcher` reports to the newest live `lead` when `!starter.live`, but `reviewer` and `verifier` reports still queue to `target.started_by`.
  - `sessions.event` (`turn-failed`, `viewer/app/sessions.js:904-906`) and `notifyEnded` (`viewer/app/sessions.js:1141-1144`) also enqueue to `target.started_by`.
  - `quiet.checkQuiet` (`viewer/app/quiet.js:42-51`) looks up `starter` by `s.started_by`; if `!starter?.live`, it raises a `needs` card (`reason: 'dead'`) instead of routing to a successor lead.
  - Consequently, if a child started by `lead-1` finishes or asks a question **after** `lead-2` has already started, its message/result lands in `lead-1.queue` (where `deliver` never runs because `lead-1.live === false`) unless rerouted.
- `stopSession` (`viewer/app/sessions.js:1097-1102`) already allows a new `lead` to stop sessions started by an older `lead` (`starter?.role === caller.role`).

## 4. Existing succession edges and transition failure modes

- **No lead succession edge exists**: `thread.sessions` appends `role: 'lead'` records named `wc-<id>-lead`, `wc-<id>-lead-2`, etc. (`viewer/app/sessions.js:257-266`) with `started_by: null`. Worker replacement (`replacedWorker`, `viewer/app/sessions.js:1070-1093`) checks tmux liveness and reuses `{ worktree, branch }`, without storing a persistent `replaces`/`predecessor` link.
- **Startup failure**: `startSession` (`viewer/app/sessions.js:393-411,528-541`) can leave a new session in `status: 'waiting'` (if no account has room, retried by `retryWaiting` every 60s or on usage events, `viewer/app/sessions.js:1248-1272`) or `status: 'failed'` (`live: false`, or `unanswered_start` on 503). If the old lead was already stopped before starting the successor, a failed/waiting successor leaves the thread without an active lead; if the old lead is still live, `restartLead` refuses (`409 lead is still live`).
- **Overlapping work**: Running two leads concurrently or stopping a mid-turn lead risks overlapping edits in `thread.worktree`, duplicate card writes, or `lead.md:1185-1219` restart cleanup tearing down in-flight children.
- **Repeated switches**: Repeated successions append `lead`, `lead-2`, `lead-3`, etc. `restartLead` (`viewer/app/threads.js:363-371`) drains queues from all `!live` leads; `chat.js:149` merges all `role === 'lead'` transcripts.

## 5. Agents tree and public lifecycle projection

- `agents.buildAgents` (`viewer/app/agents.js:74-78`) sorts `role === 'lead'` sessions newest-first, picks `const lead = leads[0]`, and **drops all older leads** from `visible`: `const visible = sessions.filter((s) => s.role !== 'lead' || s === lead);`. Any child whose `started_by` is in `leadNames` is attached to `root` (`lead[0]`, `viewer/app/agents.js:96`).
- `viewer/app/API.md:199` documents `GET /wheelchair/api/agents` as returning `session` (the newest lead) and `children`.
- `viewer/pages/agents.js:239` renders a single root (`const content = branch({ node: lead.session });`).
- `viewer/pages/views.css:341-364` lays out `.agents-branch` vertically (`flex-direction: column`) with `.agents-children` below it (`display: flex; margin-top: 30px`) and CSS `:before`/`:after` connectors. There is no horizontal left-to-right predecessor-to-successor row or connector between finished leads and their connected successor.
- `arrange()` (`viewer/pages/agents.js:215-222`) decks finished siblings of the same role/parent; any lead succession representation will need to avoid collapsing finished leads into a child deck if they are meant to stay visible to the left of their successor.

## 6. Design questions (open)

1. **Trigger and threshold**: Manual action vs. automatic succession, and what usage threshold defines "almost out of usage" (e.g., `settings.leave`, `notify_below`, `margin`, or a dedicated setting).
2. **Provider scope**: Whether lead succession stays within `thread.provider` (`isPinnedThreadLead`) or can cross providers when the current provider's accounts are all low.
3. **Session model**: Starting a new `lead` session (`wc-<id>-lead-N`) with a persisted succession link (matching "finished lead to the left of its connected successor" in Agents) vs. `liveSwitch` (same session, no predecessor node).
4. **Live child sessions**: Whether still-live children (`sub-lead`, `reviewer`, `verifier`, `designer`, `mapper`) have their messages/results/quiet checks rerouted to the active lead, and whether `lead.md`'s restart cleanup rules change for planned succession.
5. **Handoff context**: What extra state (current step, active children, succession metadata) should be passed to the successor lead beyond `[wc:context restart]`.

## What I did not look at

- `machine/service.js` internals of `switchSession` and tmux/worktree spawning.
- Individual connector `machine.js` implementations.
- `viewer/pages/thread.js` rendering of `[wc:context ...]` bubbles.
- Running any test suites.
