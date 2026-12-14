---
slug: project-lead-hand-thread
status: ready-for-review
created: 2026-12-14
---

# Hand a thread to the project lead

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(Empty — all open questions settled.)*

## Watch List

*(Empty — all watch list items W1–W4 settled in Decision Log D7–D11 and Spec.)*

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Planning mode: `thorough`. | Collin chose Thorough so permission boundaries, live-update actions, and restart recovery are designed up front. | user |
| D2 | Keep security/trust-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) Collin-only (403 for project lead) and escalate them to Collin in project-lead chat when a delegated thread hits one. | Required by `IDEA.md` Constraints: safety-critical actions requiring Collin's direct approval cannot be silently bypassed. | defaulted |
| D3 | Start handoffs directly from project-lead chat (no separate confirmation card when the target finish is clear; ask a clarifying question if vague). Auto-follow the thread, show an active handoff indicator with target finish and one-tap Stop button in both project chat and the target thread, and keep the delegation record reusable by part 3's scheduler. | Chosen by Collin (`6e8c82ba`): lowest friction when he already asked in chat, while keeping clear visibility and instant revocation on both surfaces. | user |
| D4 | Close all routine thread-driving action gaps for the project lead: open and edit unopened stubs, start follow-ups from `done` cards (`start-thread`), dismiss or `stop-and-restart` system `needs` cards, live-restart a stuck lead / retry failed delivery, and set verification level or board group on thread start or via a verification action. Keep destructive force-archiving (`archive-confirmed`) and the five security-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) Collin-only. | Chosen by Collin (`924bce86`): lets the project lead drive a thread from stub to PR without stalling on routine buttons, while keeping destructive and trust-boundary actions under Collin's direct control. | user |
| D5 | Allow project chat to spin up dedicated read-only `researcher` helpers (running in the project lead's read-only sparse clone on the configured researcher tier/provider) for deep cross-repo, doc, or web research without clogging or blocking project chat. Coding stays strictly in threads. | Chosen by Collin (`531c0558`): keeps heavy background diagnosis out of project chat while preserving the read-only boundary above the code. | user |
| D6 | Overlap with e2825bec7f77: Keep our delegation and thread-action work in the shared project-lead files (`project-lead-actions.js`, `wc.js`, `protocol/app/project-lead.md`, `thread.js`, `assistant-popup.js`), using `delegate`/`delegations` so we do not collide with `e2825bec7f77`'s file-transfer `handoffs` action; `e2825bec7f77` was doing project-lead chat file attachments and transfers, not thread delegation. (overlap card 1e5e6eae-a7f4-43f5-92cb-e24a67bf39ec) | Chosen by Collin (`1e5e6eae`): overlap is small and sits in separate commands and header/dropdown UI areas. | user |
| D7 | Agreed mockups (question `0b94d638-f39f-452f-88de-5695ee55da8a`, group `ga-f7a01104-2c0f-4f76-a049-56a9df388253`, version `gv-3747c950-595b-4424-aadb-f34f6ca20a4b`): (1) `d49827a1-2d1f-4c3d-a390-11d35bf69db1` `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-desktop.html` "Followed threads dropdown (desktop)" 1280x800; (2) `031318d3-83a5-4413-b312-a21490c5c225` `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-phone.html` "Followed threads dropdown in popup (phone)" 390x844; (3) `c07edc71-8937-4fc8-9db5-c1390290f91f` `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-phone.html` "Target thread with active handoff (phone)" 390x844; (4) `f480bff2-40ad-45a0-834d-de82269a34ee` `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-desktop.html` "Target thread with active handoff (desktop)" 1280x800. | Approved by Collin (`0b94d638`). | user |
| D8 | Delegation state ownership: add dedicated `viewer/app/project-delegation.js` owning `dest._project_delegations[sourceId]` (protected via `protectDestinationState` / `ALLOW_FOLLOW_WRITE` and `PRIVATE_KEYS`) with one retirement hook from `project-follow.js`, rather than nesting delegation inside `_project_follows[sourceId]` in `project-follow.js`. Require `open-stub` before `delegate` for unopened stubs. | Compared against nesting in `project-follow.js` (already 1,607 lines): dedicated module keeps follow-generation invariants isolated from Part 1, gives Part 3's scheduler a clean contract, and preserves `project-follow.js`'s unopened-stub invariant. | adopted |
| D9 | Scoped follow-update fence (W3): use hub-authoritative `followTurnScope(thread, session)` + machine-side `follow_update_delegated` flag (relaying delegated turns synchronously to hub, computing `allowedTargets = turn.delegated_thread_ids ∩ active(_project_delegations)` on every call, never mixing delegated and non-delegated facts in one turn), rather than adding a separate `delegation_wake` turn channel. | Compared against a separate turn channel: avoids duplicating ~2,000 lines of delivery/recovery/hiding and queue-ordering races while enforcing immediate mid-turn Stop revocation on the hub and zero regression for non-delegated follows. | adopted |
| D10 | `deriveSourceFacts` additions (W2): emit `delegation_only: true` facts for open `offer` cards and open broken `check` cards (skipping running `post_verify` to avoid wakeup spam), delivered only when delegation is active for that source thread. | Lets a delegated project lead wake when a thread offers planning or reports a broken check without adding noise to plain follow subscriptions. | defaulted |
| D11 | `PAIR_LIMIT` for delegated threads (W4): keep the 20 messages/thread/hour safety ceiling, reset its window on delegation activation (`budget_reset_at`), and on limit hit record `limit_paused_at` and return a clear `422` instructing the project lead to post a `needs` card in project-lead chat so it escalates cleanly instead of stalling. | Preserves runaway-loop protection while giving Collin an immediate visible escalation and one-reply reset. | defaulted |

## Spec

### Mockups

| Path | Screen / State | Size |
|------|----------------|------|
| `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-desktop.html` | Followed threads dropdown (desktop) | 1280x800 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-phone.html` | Followed threads dropdown in popup (phone) | 390x844 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-phone.html` | Target thread with active handoff (phone) | 390x844 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-desktop.html` | Target thread with active handoff (desktop) | 1280x800 |

### 1. Thread Delegation State & Lifecycle (`viewer/app/project-delegation.js`)

#### 1.1 Owner, data shape & write protection
- **Promised owner:** `viewer/app/project-delegation.js` owns the delegation schema, target-finish milestones, budget/limit state, and lifecycle API (`delegate`, `stop`, `stopFromUi`, `list`, `isActive`, `onFollowRetired`, `publicForTarget`).
- **Storage:** Stored on the project-lead thread at `dest._project_delegations[sourceId]`:

```js
{
  thread_id: "<sourceId>",
  status: "active" | "completed" | "stopped" | "retired",
  target_finish: "plan_ready" | "plan_approved" | "pr_built" | "merged_done" | "custom",
  target_finish_label: "Built PR", // 1 line, trimmed, <= 120 chars
  boundary_note: null,             // optional 1 line, trimmed, <= 300 chars
  origin: "chat" | "schedule",     // "chat" in part 2; "schedule" for part 3
  schedule_id: null,               // optional opaque string for part 3
  follow_generation: 3,            // bound to _project_follows[sourceId].generation
  activated_at: "<ISO>",
  updated_at: "<ISO>",
  ended_at: null,
  end_reason: null,                // user_stop|lead_stop|finish_reached|unfollow|archived|handed_off|deleted|project_changed
  budget_reset_at: "<ISO>",        // resets PAIR_LIMIT window on activation
  limit_paused_at: null,           // set when 20 msg/hr cap hit
}
```

- **Write & privacy protection:** Add `_project_delegations` to `protectDestinationState` (`viewer/app/project-follow.js:176`, guarded by `ALLOW_FOLLOW_WRITE`), `PRIVATE_KEYS` in `viewer/app/project-follow.js:10-15`, and `PRIVATE_KEYS` in `viewer/app/follow-through-publication.js:13`. All writes to `_project_delegations` run through the same destination-thread lock domain and `ALLOW_FOLLOW_WRITE` guard as `_project_follows`.
- **Default labels:** `plan_ready` → `"Plan ready for review"`, `plan_approved` → `"Approved plan"`, `pr_built` → `"Built PR"`, `merged_done` → `"Merged / done"`. `custom` requires a non-empty `target_finish_label` (400 otherwise). Reject unknown `target_finish` values (400).
- **Activation policy:** Starts directly from project-lead chat with no confirmation card when the target finish is clear; if vague, the project lead asks a clarifying question first (D3).

#### 1.2 Lifecycle & restart recovery
- **Activate (`delegate`):**
  1. Enforce same-project via `projectPolicy.target(sourceId)` and require an opened, non-special, non-archived, non-handed-off target thread. For an unopened stub, refuse with `409` instructing the caller to run `open-stub` first (preserving `project-follow.js`'s unopened-stub invariant, D8).
  2. Auto-ensure an active follow subscription via `projectFollow.follow(hub, destId, sourceId)` and bind `follow_generation` to `_project_follows[sourceId].generation`.
  3. Upsert `dest._project_delegations[sourceId]` with `status: "active"`, `budget_reset_at: nowIso`, `limit_paused_at: null`, `ended_at: null`, `end_reason: null`. Re-calling on an already active delegation updates `target_finish`, `target_finish_label`, `boundary_note`, `updated_at`, and `budget_reset_at` in place.
  4. Enqueue any currently open `delegation_only` baseline facts (open `offer` or broken `check`, §2.1) into `dest._project_follow_pending` and schedule delivery immediately.
- **Stop (`stop-delegation` / UI Stop):**
  - Sets `status: "stopped"` (or `"completed"` when `reason === "finish_reached"`), `ended_at: nowIso`, `end_reason` (`"user_stop"`, `"lead_stop"`, or `"finish_reached"`). Idempotent (`already_stopped: true` if not active).
  - Keeps `_project_follows[sourceId]` active unless unfollowed separately (D3).
  - Takes effect immediately for any in-flight follow-update turn (§2.2).
- **Coupled retirement:** `viewer/app/project-follow.js` calls `projectDelegation.onFollowRetired(dest, sourceId, reason, nowIso)` inside `unfollow` (`:854`) and `reconcileSource` (`:1344,1362`) so unfollow, archive, handoff, delete, or project-change automatically retire any active delegation (`status: "retired"`, `end_reason: reason`).
- **Finish reached:** When `done`, `merged`, or `package_finished` is delivered for a delegated thread, the delegation stays active for that final turn so the project lead can verify, summarize, and call `stop-delegation <id> --reason finish_reached`.
- **Restart recovery:** Persisted on disk in the project-lead thread; existing `project-follow.js:1481` (`reconcileAll`) and `project-lead.js:303-361` (`recover`) restore pending updates and restart dead project leads automatically.

#### 1.3 CLI & Hub actions (distinct from `e2825bec7f77`'s `handoffs`)
In `viewer/app/wc.js` (`assistantRequest`, `projectLead = true`) and `viewer/app/project-lead-actions.js`:
- `wc.js project-lead delegate <thread> --finish <plan_ready|plan_approved|pr_built|merged_done|custom> [--finish-label <text>] [--boundary <text>]` → `{ ok: true, delegation, follow }`
- `wc.js project-lead stop-delegation <thread> [--reason <lead_stop|finish_reached>]` → `{ ok: true, already_stopped, delegation }`
- `wc.js project-lead delegations` (read-only) → `{ ok: true, delegations: [...] }`

---

### 2. Scoped Live-Update Delivery, `deriveSourceFacts` (W2), Fence (W3) & `PAIR_LIMIT` (W4)

#### 2.1 `deriveSourceFacts` additions (W2)
In `viewer/app/project-follow.js`:
- **Open `offer` cards:** In `deriveSourceFacts` (`:303-336`) and `collectOpenBaselineFacts` (`:440-525`), emit for open `offer` cards (`!replaced && !answered && !retracted_at`): `key: "offer:" + id`, `category: "decision"`, `card_id: id`, `card_kind: "offer"`, `label: "Offer ready (plan or keep talking)"`, `delegation_only: true`.
- **Broken `check` cards:** Emit for open `check` cards with `steps.some(s => s.agent === 'broken')` on the current completion (`sameCheckCompletion`, `threads.js:1276-1278`): `key: "check:" + id`, `category: "decision"`, `card_id: id`, `card_kind: "check"`, `label: "Check found broken steps"`, `delegation_only: true`.
- **`post_verify`:** Intentionally **not** emitted while `state === "running"` (normal progress, not a stall).
- **Non-delegated preservation & deduplication:** `reconcileSource` (`:1386`) and `collectOpenBaselineFacts` skip `delegation_only: true` facts unless `dest._project_delegations?.[sourceId]?.status === 'active'`. `journal.episodes` deduplicates; `computeFactOpenState` (`:573-602`) handles open `offer` and broken `check` state.

#### 2.2 Scoped turn fence enforcement (W3)
1. **`viewer/app/project-follow-delivery.js`:**
   - `reserveForDelivery` (`:446-481`): check `projectDelegation.isActive(thread, fact.source_thread_id)`. Never mix delegated and non-delegated facts in one submission. Set `next.follow_update_delegated` (boolean) and `next.delegated_thread_ids` (array of source thread IDs).
   - `formatUpdateText` (`:128-140`): preserve exact existing informational header for non-delegated turns; for delegated turns, emit a header naming the active delegation, `target_finish_label`, `boundary_note` (if any), and the scoped action/escalation rules.
   - Pass `follow_update_delegated` on the machine submit payload; `applyConsumed` (`:503-527`) persists `delegated_thread_ids` on `target._follow_update_turn`.
   - Export `followTurnScope(thread, sessionName)`:
     - Outside a follow-update turn: `{ fenced: false }`.
     - During an uncertain, detached, ended, or non-delegated follow-update turn, or when `turn.delegated_thread_ids ∩ active(_project_delegations)` is empty: `{ fenced: true, mode: "read-only", allowedTargets: new Set() }`.
     - Otherwise: `{ fenced: true, mode: "delegated", allowedTargets }` where `allowedTargets` is the live intersection `turn.delegated_thread_ids ∩ active(_project_delegations)` — so Collin tapping **Stop** revokes write authority immediately even mid-turn.
2. **`machine/lib/lead-input.js:154-168` & `machine/service.js:7754,7798,7953`:**
   - Add `followUpdateFenceMode(session)` → `"none" | "read-only" | "delegated"` (returns `"read-only"` if `follow_update_recovery_stop` is set or any active/unsettled `follow_update` receipt has `follow_update_delegated !== true`).
   - `/v1/agent/project-lead` (`:7953`): `"read-only"` keeps the existing 403 block on state-changing actions (adding `delegations` to the read-only allowlist); `"delegated"` relays synchronously to hub for hub-authoritative scope enforcement.
   - `/v1/agent/cards` (`:7798`): `"read-only"` keeps the existing 403 block; `"delegated"` permits ONLY `question | needs | resolve | retract` and relays **synchronously** to hub (503 if hub unreachable; never spooled offline).
   - `/v1/agent/session` (`:7754`): `"read-only"` blocks `start | stop` (403); `"delegated"` relays to hub.
3. **`viewer/app/project-lead-actions.js:184` & `viewer/app/cards.js:309`:**
   - `READ_ONLY_ACTIONS = { threads, thread, follows, follow-history, delegations, board }` (always allowed).
   - `DELEGATED_TURN_TARGET_ACTIONS = { message, press, dismiss, restart, live-restart, retry-delivery, open-stub, edit-stub, verification, stop-delegation }` (plus targetless `refresh`).
   - When `scope.fenced`: if `scope.mode !== 'delegated'`, throw `403 'follow update turns are read-only'`; if `scope.mode === 'delegated'`, allow only `refresh` or `DELEGATED_TURN_TARGET_ACTIONS` where `scope.allowedTargets.has(input.thread)` — otherwise throw `403 'follow update turns may only act on the delegated thread'`.
   - Preservation: non-delegated followed threads, arbitrary other threads, `start`, `save-idea`, `archive`, `board-group`, `board-move`, `follow`, `unfollow`, `delegate`, `memory-save`, `memory-correct`, `file`/`image` cards, and the 5 security cards remain blocked during delegated follow-update turns.
   - In `viewer/app/cards.js:309`: `"read-only"` throws `409 'a follow-update turn may not post cards'`; `"delegated"` permits only `question | needs | resolve | retract` (`409` for `file | image`).

#### 2.3 `PAIR_LIMIT` for delegated threads (W4)
In `viewer/app/assistant-actions.js:126-129`:
- Keep `PAIR_LIMIT = 20` messages/thread/hour as a runaway-loop ceiling.
- When `source` has an active delegation for `target.id`, compute `since = Math.max(Date.parse(source.user_at) || 0, Date.parse(delegation.budget_reset_at) || 0, Date.parse(delegation.activated_at) || 0)`.
- When the 20-message limit is hit: record `delegation.limit_paused_at = nowIso` (under `ALLOW_FOLLOW_WRITE`), save `source`, and throw `422 'message limit reached: 20 messages within an hour; escalate to the user in project chat to continue or stop delegation'`.
- The project lead posts a `needs` card in project-lead chat (allowed during delegated turns) so Collin sees the pause immediately; Collin's reply in project-lead chat advances `source.user_at` and resets the window.

---

### 3. Routine Thread-Action Parity (D4)

All target-bearing actions enforce `policy.target(input.thread)` (same project) and `handoff.refuseFrozen`:

| Action (`wc.js project-lead ...`) | Server / CLI implementation | Gate / Attribution |
|---|---|---|
| `press <t> <c> --action start-thread --value <row>` | `viewer/app/threads.js:1343`: allow `by === 'assistant'` when `attribution === 'project-lead'` (still blocking personal assistant if `attribution !== 'project-lead'`). | Preserves `[wc:project-lead]` & `answered_by: 'project-lead'`. |
| `press <t> <c> --action stop-and-restart` | `viewer/app/threads.js:1173`: allow when `attribution === 'project-lead'`. | Calls `succession.pressRecovery(hub, thread, card)`. |
| `dismiss <t> <c>` | New action in `wc.js` & `project-lead-actions.js`. Require `card.kind === 'needs' && card.system` (`403` otherwise); call `hub.dismiss(t, c)` (`threads.js:1412-1424`). | Preserves `initialization_recovery` and `blockingNeeds` refusals. |
| `open-stub <t> [--start-now]` | New action in `wc.js` & `project-lead-actions.js`. Refuse `target.package_of` (`409`, matching `routes.js:1547`); call `hub.openStub(t, { start_now })` (`threads.js:342`). | Returns `{ ok: true, waiting, thread, url }`. |
| `edit-stub <t> --title <t> --text-file <f> [--expected-title <t>] [--expected-text-file <f>]` | New action in `wc.js` & `project-lead-actions.js`. Calls `hub.updateStub(t, ...)` (`threads.js:297`); `409` on conflict. | Preserves credential guard & unopened-stub checks. |
| `start --message-file <f> [--title <t>] [--verification <full\|quick\|skip>] [--group <g\|none>]` | Extend `wc.js:215-219` & `assistant-actions.js:111-120` to pass `verification` & `group` to `hub.createThread` (`threads.js:92,112-120,138`). | Validated by `settings.VERIFICATION_LEVELS` & `boards.resolveGroup`. |
| `save-idea ... [--verification <full\|quick\|skip>]` | Extend `wc.js:238-241` & `project-lead-actions.js:242-255` to pass `verification`. | Validated by `settings.VERIFICATION_LEVELS`. |
| `verification <t> --level <full\|quick\|skip\|default>` | Extract `PUT /threads/:id/verification` (`routes.js:1231-1253`) into `threads.setVerification(hub, id, level)` and share with both route and project-lead action (`default` → `null`). | `422` while `verifying` or a verifier is live. |
| `live-restart <t> [--expected-lead <name>] [--attempt <id>]` | New action in `wc.js` & `project-lead-actions.js`. Resolve live lead if `expected_lead` omitted (`409` if none), default UUID `attempt_id`, call `hub.liveRestartLead` (`routes.js:1584-1585`). | Refuses archived/frozen threads. |
| `retry-delivery <t> [--token <tok>]` | New action in `wc.js` & `project-lead-actions.js`. Resolve `retry_token` via `delivery-status.js:publicDelivery` if omitted (`409` if none), call `retryDelivery` (`routes.js:1495-1503`). | Idempotent retry only. |

**Preserved Collin-only 403 blocks (D2, D4):**
- `viewer/app/project-lead-actions.js:271`: block `sudo`, `command`, `private_secret`, `reach`, `permit` with `403 'that needs you'` (explicitly adding `private_secret` alongside `threads.js:1194,1200,1218`).
- `archive-confirmed` (`routes.js:1592-1595`) and `settings`/`setting` (`assistant-actions.js:33`): remain unreachable by project leads.

---

### 4. Read-Only Researcher Helpers in Project Chat (D5)

1. **`machine/service.js:7754`:** Allow `/v1/agent/session` for `agent.project_lead`. For `agent.project_lead_helper`, allow ONLY `/v1/agent/hooks` (`403` on all other `/v1/agent/*` routes).
2. **`viewer/app/sessions.js:4059-4180`:** Replace the blanket `403` at `:4061` with a project-lead branch:
   - Actions allowed: `start`, `list`, `stop` only (all others return `403 "a project lead can't do that"`).
   - `start`: require `caller.role === 'lead'` (live current project lead via `projectLead.checkCurrent`) and `payload.role === 'researcher'` — any other role (`worker`, `mapper`, `designer`, `reviewer`, `verifier`, `sub-lead`, `lead`) returns `403 'a project lead may only start researcher helpers'`. Reject `purpose`, `input_commit`, `post_verify`, `round`, `effort`, `replaces`, `verification_*`. Block during a `"read-only"` follow-update turn. Bypass `:4099` (`special(thread)`) only for `thread.project_lead && role === 'researcher'`. Omit `worktree`/`branch` at `:4173`.
   - `stop`: require `target.role === 'researcher'` when `thread.project_lead`.
   - `list`: return `{ sessions: thread.sessions.map(publicSession) }`.
3. **Launch & sandbox (`viewer/app/sessions.js:842-875`, `machine/service.js:1445-1465,1998-2002,2163,2175-2178`):**
   - `buildStartBody` sends `project_lead_helper: true`, `project_machine: thread.machine`, `codex_mode: 'sandboxed'`, no `prompt_role` (loads standard `researcher.md`), no `shared_tools`, no `worktree`/`branch`/`default_branch`. Uses the configured researcher tier/provider via `pickPlacement`.
   - `machine/service.js` validates `project_lead_helper === true` (`role === 'researcher'`, starter is the project lead on the same `thread_id`, no worktree/branch); `createWorktree` resolves the read-only `project_lead_folder` (`folder`/`multiFolder`, creating the read-only clone if missing) and returns `{ worktree: folder, branch: null, defaultBranch: null }`; `startIn` sets `codex_mode: 'sandboxed'`, `branch: null`, `default_branch: null`, `project_lead_helper: true`.
4. **Delivery & cleanup:** `deliverReport` (`sessions.js:1230-1300`) delivers the researcher's transcript `result` to `resolveLeadRecipient` (surviving project-lead restarts). Stopping/disabling a project-lead thread stops any live `researcher` helpers alongside its lead. `wc.js session <start|list|stop>` works unchanged.

---

### 5. UI Surfaces & HTTP API

- **`GET /threads/:id/project-lead-follows` (`viewer/app/routes.js:1570-1579`):** Add `delegation: null | { status: "active", target_finish, target_finish_label, boundary_note, activated_at, origin }` to each follow row.
- **`GET /threads/:id/chat` (`viewer/app/chat.js:538`):** Attach `thread.project_lead_delegation: null | { project_lead_thread_id, status: "active", target_finish, target_finish_label, boundary_note, activated_at, origin }` for ordinary threads.
- **`POST /threads/:id/project-lead-delegation/stop` (new in `viewer/app/routes.js`):** On a project-lead thread, stops `body.thread`; on an ordinary thread, locates its project's active project lead and stops `:id`. Idempotent (`end_reason: "user_stop"`), returns `200 { ok: true, already_stopped, delegation }`.
- **Frontend (`viewer/pages/thread.js:1126-1266`, `viewer/pages/assistant-popup.js:189-290`, `viewer/pages/thread.css`, `viewer/pages/assistant-popup.css`):**
  - Follow the 4 agreed mockups in `### Mockups` above:
    - `Followed threads` dropdown (full page + popup): show active handoff badge, `target_finish_label` (and `boundary_note` if present), and one-tap **Stop** button calling `POST .../project-lead-delegation/stop`.
    - Target thread header/banner: when `project_lead_delegation?.status === 'active'`, render the active handoff banner with the agreed finish, link to project-lead chat, and one-tap **Stop** button.
  - Preserve `From your project lead` / `by your project lead` attribution (`thread.js:2355,3465`, `assistant-popup.js:437,608`) and avoid edits to composer Send/take-back rendering to minimize overlap with `e2825bec7f77` (D6).

---

### 6. Protocol & Guide Updates

- **`protocol/app/project-lead.md`:**
  - Delegating a thread: activate immediately via `delegate` when Collin's target finish is clear (ask a clarifying question if vague; call `open-stub` first for unopened stubs).
  - Delegated `[wc:follow-update <id>]` turns: distinguish from read-only plain follows; act ONLY on the delegated thread within the agreed finish and boundary; escalate outside-scope decisions, the five security cards (`sudo`, `command`, `private_secret`, `reach`, `permit`), and 20-msg/hr `PAIR_LIMIT` pauses via `question`/`needs` cards in project-lead chat.
  - Finish reached: call `stop-delegation <id> --reason finish_reached` and summarize cleanly in project-lead chat.
  - Document all new routine actions (`delegate`, `stop-delegation`, `delegations`, `dismiss`, `open-stub`, `edit-stub`, `verification`, `live-restart`, `retry-delivery`, updated `start`/`save-idea` flags, and `press` for `done` `start-thread` and system `needs` `stop-and-restart`).
  - Document read-only `researcher` helpers via `wc.js session start --role researcher ...` / `list` / `stop` (stop once report arrives; coding always stays in threads).
- **`docs/guide/`:** Update the project-lead user guide page(s) and `docs/guide/README.md` to explain handing a thread to the project lead, stopping a handoff, and project-chat researcher helpers.

---

### 7. Targeted Validation Commands

```bash
npm --prefix viewer test -- viewer/test/app-project-follow.test.js
npm --prefix viewer test -- viewer/test/app-project-follow-delivery.test.js
npm --prefix viewer test -- viewer/test/app-project-follow-recovery.test.js
npm --prefix viewer test -- viewer/test/project-lead.test.js
npm --prefix viewer test -- viewer/test/assistant.test.js
npm --prefix viewer test -- viewer/test/app-project-delegation.test.js
bash machine/test/run.sh
npm --prefix viewer run test:browser -- viewer/test/app-project-lead.spec.js
npm --prefix viewer run test:browser -- viewer/test/app-assistant-popup.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-14

**Lanes:** pending (intent + mechanics, cross-family).

**Input:** `43bc4058a58d24e38c4a007b4922ed37eea31f21`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-14: Created `PLAN.md` after mapping (`0b29a12eb`) and `IDEA.md` confirmation (`9a6d83ad9`).
- 2026-12-14: Adopted planning sub-lead design comparison and Spec draft (`b00db2c5-2077-428d-90dc-120e27c99997`), settled Watch List items W1–W4, set `status: ready-for-review`.
