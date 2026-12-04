# Map: personal-assistant-followup

Checked against: `13e338e36` (`HEAD` / `origin/main`).
Sources reviewed: `docs/plans/personal-assistant/PLAN.md`, `docs/plans/personal-assistant/graphs/mockup-{thread,threads,closed}-desktop.html`, `docs/plans/assistant-settings/PLAN.md`, `viewer/app/{assistant,assistant-actions,cards,chat,hub,project-lead,quiet,remote-plan,routes,sessions,status,threads,views,wc}.js`, `viewer/pages/{assistant-popup,thread,threads}.js`, `viewer/pages/{assistant-popup,thread}.css`, `connectors/hub-common.js`, `connectors/{claude,codex,agy,pi,kimi}/hub.js`, `machine/service.js`, `machine/lib/project-tools.js`, `protocol/app/assistant.md`.

```text
1) Settings followup (Row 1 — shipped in PR #217):
   Collin -> assistant chat -> wc.js assistant settings/setting -> assistant-actions.js
     -> routes.invokeSettings / background -> settings store (19 targets)
   Manual boundary (unchanged): Projects -> Settings -> project-tools -> PR / local keys

2) Proactive notices (Row 2 — unbuilt):
   machine spool (5s, delivery_id) -> hub /api/machine/{cards,session-event} (deduped)
     + hub timers (pollDead 10s, checkQuiet, sweepMerges 60s)
     -> canonical state (status.collectNeeds / doneBoundary / isMerged / system needs)
     -> [gap] -> assistant thread (chat/card or edge-triggered coalesced wake)

3) Parity & polish (Rows 3–9 — unbuilt at HEAD):
   queued assistant press (source:'card') -> thread.js/popup.js filter source:'user' (Row 3)
   assistant-actions.thread recent -> missing sinceImport cutoff (Row 4)
   threads.js dot colour / popup newestAt / thread.css & popup.css vs mockups (Rows 5–9)
```

## 1. Deferred Row 1: PR #217 Coverage & Remaining Project-Tool Boundaries

PR #217 (`docs/plans/assistant-settings/PLAN.md`) is implemented at HEAD:

- **CLI & hub dispatch:** `viewer/app/wc.js:119-139,284` exposes `wc.js assistant settings [--include-history]` (retries on 503) and `wc.js assistant setting <target> --file <json-file>` (never auto-retries). `viewer/app/assistant-actions.js:23-31,138-192` routes them through `routes.invokeSettings` (`viewer/app/routes.js:1273`) and `background.js`/`diagram-sensitivity.js` across 19 targets.
- **Confirmed coverage:** Models (`model`, `models-heads-up`, plus `other_agents`, `provider_orders`, `review_families`, `escalation`, `lead_tier_notice_dismissed` in `preferenceKeys`), accounts metadata (`account-add`, `account-update`, `account-remove`, `account-restore`, `harness`), and auto-merge (`auto_merge`, `auto_merge_delete_branch` in `preferenceKeys`) are all live (`viewer/app/assistant-actions.js:138-160`).
- **Remaining project-tool boundaries (manual by Decision 5):** `docs/plans/assistant-settings/PLAN.md:32` explicitly keeps project-tool PR edits manual. At HEAD, `/wheelchair/api/project-tools/{read,save,remove-key,key-status,unity-prep,builtin-prep,windows-status}` (`viewer/app/routes.js:100-117`) pass through directly to `/v1/project-tools/*` on the selected machine (`machine/lib/project-tools.js:169-281`), where `save` edits `.mcp.json` in a temporary worktree and pushes a branch for a GitHub PR or writes machine-local keys. None of those endpoints appear in `assistant-actions.js`, and `protocol/app/assistant.md:55-62` directs Collin to `Projects → <project> → Settings` (alongside other manual-only boundaries: turning off the assistant itself `403`, browser-local `enter_to_send`, provider sign-ins/CLI installs, `/shared-keys/*` at `viewer/app/routes.js:118-132`, and background image file uploads).

## 2. Deferred Row 2: Transitions, Cross-Machine Delivery, Assistant Lifecycle & Minimal Wakes

### Canonical thread transitions (`done`, `stuck`, `Needs you`)

- **`done` / `merged`:** `cards.applyCard` (`viewer/app/cards.js:276-281,393`) records `done` cards; `auto-merge.afterCheck` (`viewer/app/cards.js:400`) triggers after `check` cards; `threads.sweepMerges` (`viewer/app/threads.js:861`, run every 60s by `hub.js:119`) emits `merged` cards. `viewer/app/status.js:32-62,80-109` (`doneBoundary`, `isMerged`, `resolveThreadStatus`) is the canonical status resolver shared by `views.js`, `routes.js`, `chat.js`, `agents.js`, `packages.js`, and `boards.js`.
- **`stuck`:**
  - `sessions.sessionEvent` (`viewer/app/sessions.js:891-902`) adds system `needs` cards `'Session stuck at startup'` (`type === 'stuck'`) and `'Permission needed'` (`type === 'prompt' && notification_type === 'permission_prompt'`), setting `target.needs_open = true`.
  - `sessions.sessionEvent` (`viewer/app/sessions.js:843-855`) handles `type === 'turn-failed'`, notifying `started_by` or adding `"The lead's turn failed"` for a lead.
  - `sessions.notifyEnded` (`viewer/app/sessions.js:1080-1098`, called from `stopManagedSession` and `pollDead`) adds `'Session ended'` (helper with `end_reason`) or `'Sessions ended'` (dead lead).
  - `quiet.alert` (`viewer/app/quiet.js:25-31`, called by `checkQuiet` via `hub.js:118`) escalates unresponsive helpers to `'An agent stopped without reporting'`.
- **`Needs you`:** `status.collectNeeds(thread)` (`viewer/app/status.js:6-20`) is the single canonical filter: open (`!replaced && !answered && !retracted_at`) cards of kind `question`, `needs`, `approval`, `reach`, `permit`, `command` (`state` in `['waiting', 'starting']`), or `sudo` (`state === 'waiting'`). All system `stuck` cards above are `kind: 'needs'`, so they surface through `collectNeeds`.

### Cross-machine delivery & dedupe

- **Machine → hub:** `machine/service.js:362,536-537,2019-2058` spools cards and session events under `<stateDir>/spool/{cards,events}` with a UUID `delivery_id` and drains every 5s (`spoolInterval`) to `/api/machine/cards` and `/api/machine/session-event`.
- **Hub dedupe:** `cards.applyCard` (`viewer/app/cards.js:145-146,393`) and `sessions.sessionEvent` (`viewer/app/sessions.js:788-795,915-916`) ignore duplicate `delivery_id`s using a rolling 500-entry `thread.delivered_ids` array.
- **Hub-side sweeps & remote plans:** `pollDead` runs every 10s (`viewer/app/hub.js:117`, `sessions.js:1112`), `retryQueues` + `checkQuiet` run on `queueRetryInterval` (`hub.js:118`), `pollMerged` runs every 60s (`hub.js:119`), and `remotePlan.refresh` (`viewer/app/remote-plan.js:25-47`, 30s throttle) updates `slug` and `last_status` asynchronously on list/features reads.

### Assistant lifecycle, queue & transcript constraints

- **Lifecycle:** `assistant.change(hub, on)` (`viewer/app/assistant.js:31-52`) creates/starts or restarts the `assistant: true` thread on `"on"`, and stops all live sessions on `"off"`. `threads.restartLead` (`viewer/app/threads.js:272-361`) always starts the assistant fresh (`special(thread)`), dropping queued `card`/`auto_group` entries, retracting open `question`/`needs` cards, and preserving queued `user` messages.
- **Queue & coalescing:** `sessions.enqueue` / `sessions.deliver` (`viewer/app/sessions.js:592-689`) persist queue items before submit, guard delivery with `held(target)` and `submit_id`, and already support coalescing/dropping stale background entries via `auto_group` (`sessions.js:628-636`; `project-lead.js:153-225`).
- **Critical transcript constraint:** `connectors/hub-common.js:93` returns `[]` for any turn starting with `[wc:from ` — hiding **both** the trigger and the assistant's reply from chat and from `assistant-popup.js`.

### Surfacing timely notices with minimal model wakes

- **Option A — Zero-wake hub notices (lowest cost):** On state edges (`cards.applyCard`, `sessions.sessionEvent`, `sessions.notifyEnded`, `quiet.alert`, `threads.sweepMerges`), write a hub-synthesized chat notice or card directly into the assistant thread (when `assistant.isOn(hub)`), which `assistant-popup.js:136-148,482` already picks up on its 2s/10s poll to light the unread dot without waking the model.
- **Option B — Edge-triggered, coalesced model wakes:** Trigger only on rising transitions (not periodic polls), gated on `assistant.isOn(hub)` and `lead_live` (avoiding auto-restarting a dead assistant lead, respecting Decision 17 fresh-start). Dedupe per `(thread_id, kind, card_id|head)` and coalesce pending notices in the queue (reusing the `auto_group` replacement pattern in `sessions.js:628-636`). Because `[wc:from app]` turns are hidden by `connectors/hub-common.js:93`, a model wake whose reply should appear in chat needs either a new visible marker in `renderTurn` (`connectors/hub-common.js:91-125`) or the assistant posting a card.

## 3. Deferred Rows 3–9 Against HEAD & Mockups

| Row | Status at HEAD | Evidence (`file:line`) | Targeted regression surfaces |
|---|---|---|---|
| 3 | **Open** | `viewer/pages/thread.js:307-310` (`waitingEntries`) and `viewer/pages/assistant-popup.js:117` filter `q.source === 'user'`; `viewer/app/threads.js:668,689,714,790` enqueue presses as `source: 'card'`. `thread.js:1220-1229` (`pendingText`) already formats `[wc:assistant] [card ...]`. | `viewer/test/app-assistant.spec.js`, `viewer/test/app-assistant-popup.spec.js`, `viewer/test/assistant.test.js` |
| 4 | **Open** | `viewer/app/assistant-actions.js:82-93` slices `chat.items` without applying `entry.snapshot.imported?.at`, unlike `viewer/pages/thread.js:1151-1155` (`sinceImport`). | `viewer/test/assistant.test.js` |
| 5 | **Open** | `viewer/pages/thread.css:228-244,357-365` has no `body.assistant-thread` composer height override; `viewer/pages/thread.js:85` (`list-collapse`) is not hidden for `body.assistant-thread`. | `viewer/test/app-assistant.spec.js`, `viewer/test/app-assistant-phone.spec.js`, `viewer/test/app-threads.spec.js` |
| 6 | **Open** | `viewer/pages/threads.js:187` sets `colour = n ? 'amber' : ...`, turning the assistant row dot amber when `n > 0`; `mockup-thread-desktop.html:1` keeps `<span class="dot blue"></span>` beside `<span class="badge">1 needs you</span>`. | `viewer/test/app-assistant.spec.js`, `viewer/test/app-threads.spec.js` |
| 7 | **Open** | `viewer/pages/assistant-popup.js:136-141` (`newestAt`) checks only `i.type === 'assistant' || i.type === 'context'` and `d.cards`, omitting `type: 'tool'` (`connectors/*/hub.js`) and `type: 'peer'` (`viewer/app/chat.js:112,119`). | `viewer/test/app-assistant-popup.spec.js` |
| 8 | **Open** | `viewer/pages/assistant-popup.css:3-4` (`.wc-asst-float`) has `padding: 13px 17px` and no `min-width`; `viewer/pages/assistant-popup.js:156` sets `'✦\u00a0 ' + name`. | `viewer/test/app-assistant-popup.spec.js`, `viewer/test/app-assistant-phone.spec.js` |
| 9 | **Open** | `viewer/pages/thread.css:81-82` has `.chat-wrap { max-width: 868px; padding: 24px }` (`820 px` content) and `#chat { gap: 18px }` with no `body.assistant-thread` override; `mockup-thread-desktop.html:1` has `.chat { max-width: 820px; padding: 24px }` (`772 px` content) and `.conversation { gap: 14px }`. | `viewer/test/app-assistant.spec.js` |

## 4. Recommended Independently Shippable Split

1. **Follow-up A — Assistant UI & action parity (Rows 3–9):** Small, low-risk changes scoped to `viewer/pages/{thread,threads,assistant-popup}.{js,css}` and `viewer/app/assistant-actions.js` (Row 4). Can ship immediately without touching session lifecycle or model-wake policy.
2. **Follow-up B — Proactive assistant notices (Row 2):** Dedicated planned thread covering hub transition hooks (`cards.js`, `sessions.js`, `quiet.js`, `threads.js`), zero-wake vs. coalesced model-wake policy, `connectors/hub-common.js` visibility if model replies are shown, and `protocol/app/assistant.md` rules.

## Not Looked At

- Full `viewer/pages/settings.js` UI handlers and `viewer/app/auto-merge.js` GitHub polling internals.
- Browser-rendered pixel measurements of `mockup-closed-*.html` vs `.wc-asst-float` in Chromium/Firefox.
- Multi-machine network failure recovery beyond `machine/service.js` spooling and `hub.js` timers.
