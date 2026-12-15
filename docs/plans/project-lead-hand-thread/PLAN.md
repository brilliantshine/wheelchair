---
slug: project-lead-hand-thread
status: verifying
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
| D12 | Continue plan review after Round 3 check-in (`317ed387-ff0d-49c5-a451-d93564a5d9a4`): Collin pressed Keep going, resetting the soft check-in interval to run the next review round on the updated Spec. | Chosen by Collin (`317ed387-ff0d-49c5-a451-d93564a5d9a4`) after Round 3. | user |
| D13 | Split automatic mid-turn empty-queue crash recovery for delegated turns into its own follow-up thread (`f46e310e-b41f-4fc0-9ce0-bdcd91e849de`, Round 6). Keep persisted `dest._project_delegations` on disk and existing pending follow-update / user-message recovery in this thread. | Chosen by Collin (`f46e310e-b41f-4fc0-9ce0-bdcd91e849de`): lets the main handoff feature move cleanly to building while giving mid-turn empty-queue crash recovery its own focused thread. | user |

## Spec

### Architecture Overview

```mermaid
flowchart LR
  User["Collin (Project chat or Target thread)"]
  PL["Project lead"]
  Store["dest._project_delegations"]
  Follow["project-follow & delivery (v2)"]
  Fence["Machine + Hub scoped fence"]
  Target["Target thread (lead & helpers)"]
  Researcher["Read-only researcher helper"]

  User -->|"Ask to hand off thread"| PL
  PL -->|"delegate (withFollowAndSourceLock)"| Store
  Store -->|"active delegation_id + target finish"| Follow
  Target -->|"cards, milestones, blockers"| Follow
  Follow -->|"delegated follow-update + submit_id"| Fence
  Fence -->|"allowedTargets intersect active delegation_id"| Target
  Fence -->|"escalation cards / finish notice"| User
  User -->|"One-tap Stop"| Store
  PL -->|"Project chat only"| Researcher
  Researcher -->|"Visible reply"| User
```

### Mockups

| Path | Screen / State | Size |
|------|----------------|------|
| `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-desktop.html` | Followed threads dropdown (desktop) | 1280x800 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-phone.html` | Followed threads dropdown in popup (phone) | 390x844 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-phone.html` | Target thread with active handoff (phone) | 390x844 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-desktop.html` | Target thread with active handoff (desktop) | 1280x800 |

### 1. Thread Delegation State & Lifecycle (`viewer/app/project-delegation.js`)

#### 1.1 Owner, data shape & write protection
- **Promised owner:** `viewer/app/project-delegation.js` owns the delegation schema, target-finish milestones & satisfaction checks, budget/limit helpers, completion notice emission, and lifecycle API (`delegate`, `stop`, `stopFromUi`, `list`, `isActive`, `isDelegationActive`, `onFollowRetired`, `publicForTarget`, `cacheKeyForTarget`).
- **Storage:** Stored on the project-lead thread at `dest._project_delegations[sourceId]`:

```js
{
  delegation_id: "<uuid>",         // fresh UUID per activation; preserved on in-place target edit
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
  limit_paused_at: null,           // projection of active peer_pauses pause; cleared on reply/re-delegation
}
```

- **Write & privacy protection:** Add `_project_delegations` and `_project_lead_notices` to `protectDestinationState` (`viewer/app/project-follow.js:176`, guarded by `ALLOW_FOLLOW_WRITE`), `PRIVATE_KEYS` in `viewer/app/project-follow.js:10-15`, and `PRIVATE_KEYS` in `viewer/app/follow-through-publication.js:13`. All writes to `_project_delegations` run through the same destination-thread lock domain and `ALLOW_FOLLOW_WRITE` guard as `_project_follows`.
- **Default labels:** `plan_ready` → `"Plan ready for review"`, `plan_approved` → `"Approved plan"`, `pr_built` → `"Built PR"`, `merged_done` → `"Merged / done"`. `custom` requires a non-empty `target_finish_label` (400 otherwise). Reject unknown `target_finish` values (400).
- **Activation policy:** Starts directly from project-lead chat with no confirmation card when the target finish is clear; if vague, the project lead asks a clarifying question first (D3).

#### 1.2 Target-finish contract & satisfaction rules
Each `target_finish` has an exact satisfaction predicate (`isFinishSatisfied(source, planStatus, target_finish)`) and wakeup evidence:
- **`plan_ready`:** Satisfied when `source` has an open `approval` card (`kind === 'approval' && !replaced && !retracted_at && !answered`), or `planStatus === 'approved'` (`resolveThreadStatus` key `'ready'`), or the thread has already progressed past planning (`plan_approved`, `implementing`, `verifying`, `done`, `merged`). Wakes on open `approval` card (standard `decision` fact) or planning questions/offers/blockers. The project lead stops at the approval gate without pressing `Start building`.
- **`plan_approved`:** Satisfied when `source` has an answered `approval` card with `answered_action === 'start-building'` (`!replaced && !retracted_at`), or `planStatus === 'implementing'`, or build/verify/done/merged has started. Wakes on the new `delegation_only` `plan_approved` completion fact (§2.1) or right after the lead presses `Start building`.
- **`pr_built`:** Satisfied when `source` has an active completion `done` card (using the existing `cards.js:128` completion lookup, excluding `retracted_at`, `replaced`, and pre-import cards) or is `merged` / `package_finished`. Wakes on `done` / `merged` / `package_finished`.
- **`merged_done`:** Satisfied when `source` is `merged` or `package_finished`. Wakes on `done` (to check PR/checks and escalate merge if needed) and finishes on `merged` / `package_finished`.
- **`custom`:** Never auto-satisfied by predicate; driven by decision/blocker/completion facts until the project lead judges `target_finish_label` met and calls `stop-delegation --reason finish_reached`.

#### 1.3 Lifecycle, lock order & restart recovery
- **Activate (`delegate`) — single coordinated transaction:**
  To avoid re-entering `hub.withThread(destId)` or exposing an intermediate follow commit before the delegation exists, `projectFollow` exports a lock-ordered transaction helper (`withFollowAndSourceLock(hub, destId, sourceId, fn)` acquiring `withSourceGate(hub, sourceId)` → `hub.withThread(destId)` → `hub.withThread(sourceId)` — matching `project-follow.js:662-664`). Inside that single lock scope, **before** scheduling delivery:
  1. Enforce same-project via `projectPolicy.target(sourceId)` and require an opened, non-special, non-archived, non-handed-off target thread. For an unopened stub, refuse with `409` instructing the caller to run `open-stub` first (preserving `project-follow.js`'s unopened-stub invariant, D8).
  2. Ensure `_project_follows[sourceId]` is `active` in place: if absent, `unfollowed`, or `retired`, create a fresh active generation (matching `project-follow.js:730`, incrementing `generation`, resetting `observed_through_seq`, setting `status: 'active'`); if `status === 'paused'`, reactivate `status = 'active'` and clear stale pause state; if already `active`, keep its `generation`.
  3. Upsert `dest._project_delegations[sourceId]`:
     - If not currently `active`: assign a **new** `delegation_id` (UUID), `status: "active"`, `follow_generation: follow.generation`, `activated_at: nowIso`, `updated_at: nowIso`, `ended_at: null`, `end_reason: null`, `budget_reset_at: nowIso`, `limit_paused_at: null`.
     - If already `active`: preserve `delegation_id` and `activated_at`, update `target_finish`, `target_finish_label`, `boundary_note`, `updated_at: nowIso`, `budget_reset_at: nowIso`, `limit_paused_at: null`.
     - Clear any prior `dest.peer_pauses?.[sourceId]` so an earlier plain-assistant cap cannot defeat activation (§2.3).
  4. Evaluate `already_satisfied = isFinishSatisfied(source, planStatus, target_finish)`.
     - Collect all currently open actionable baseline facts for `source` (open `question`, `needs`, `approval`, `reach`, `permit`, `command`, `sudo`, `offer`, broken `check`, `private_secret`, and lead blockers) using a delegation-scoped pending key (`${sourceId}:${follow.generation}:del:${delegation_id}:${fact.key}`) stamped with `delegation_id` and `delegation_only: true` so cards previously consumed on a plain follow are still delivered for the newly activated delegation.
     - If `already_satisfied` is true and no open decision/blocker is pending, return `already_satisfied: true` in the response (and when `origin === 'schedule'`, enqueue a `delegation_only: true` `finish_already_met` fact so the lead wakes and reports completion).
  5. Save `dest` once under `ALLOW_FOLLOW_WRITE = true`, release locks, then call `projectFollowDelivery.schedule(hub, destId)`.
- **Stop (`stop-delegation` / UI Stop):**
  - Runs under `hub.withThread(destId)` (serializing against all delegated target mutations, §2.2). When called by the project lead (`stop-delegation`), verify `followTurnScope(dest, callingSession, submitId)` and exact active `delegation_id` **inside** `hub.withThread(destId)` before mutating state so a tagged Stop from an earlier generation can never stop a replacement delegation after user Stop + re-delegation.
  - Sets `status: "stopped"` (or `"completed"` when `reason === "finish_reached"`), `ended_at: nowIso`, `end_reason` (`"user_stop"`, `"lead_stop"`, or `"finish_reached"`), `limit_paused_at: null`. Idempotent (`already_stopped: true` if not active).
  - **Pending cleanup for `delegation_only` facts:** For every entry in `dest._project_follow_pending` for `sourceId` with `delegation_only === true` (or matching the ended `delegation_id`): delete immediately if `status === 'pending'`; if `status === 'reserved'` or `'uncertain'`, set `cancelled_by_stop: true` so `settleAttemptInPlace` deletes it on `unsent` instead of returning it to `pending` and never re-delivers it as a plain follow. Ordinary follow facts remain active.
  - **Visible finish summary (atomic with Stop):** When `reason === "finish_reached"` and a non-empty `summary` is supplied (via `--summary` or `--summary-file`), append a persisted entry `{ id, ts: nowIso, kind: "delegation_finished", thread_id: sourceId, thread_title, target_finish_label, summary }` to `dest._project_lead_notices` inside the same `withThread(destId)` save — eliminating any ordering race between Stop revoking turn authority and posting a visible summary in project-lead chat (§5).
  - Keeps `_project_follows[sourceId]` active unless unfollowed separately (D3).
  - Takes effect immediately for any in-flight follow-update turn (§2.2).
- **Coupled retirement:** `viewer/app/project-follow.js` calls `projectDelegation.onFollowRetired(dest, sourceId, reason, nowIso)` inside `unfollow` (`:854`) and `reconcileSource` (`:1344,1362`) under `withThread(destId)` so unfollow, archive, handoff, delete, or project-change automatically retire any active delegation (`status: "retired"`, `end_reason: reason`) and run the same `delegation_only` pending cleanup above.
- **Finish reached:** When `plan_approved`, `done`, `merged`, or `package_finished` is delivered for a delegated thread, the delegation stays active for that final turn so the project lead can inspect the thread and call `stop-delegation <id> --reason finish_reached --summary "<text>"`.
- **Crash & restart recovery:**
  - Delegations are persisted on disk in `dest._project_delegations` and survive restarts.
  - Ordinary pending follow-update recovery (`project-follow-recovery.js:168,1043`) and user-message recovery (`project-lead.js:310`) continue to work unchanged: when a new follow-update arrives for an active delegation (or Collin sends a message) and no earlier delivery is uncertain, the project lead recovers and resumes normally; when an earlier delivery is uncertain, both paths still defer to the existing manual **Resume chat** requirement.
  - Automatic recovery when the project lead crashes mid-turn after the last delegated update was already consumed and the pending queue is empty is split to a follow-up thread per D13.

#### 1.4 CLI & Hub actions (distinct from `e2825bec7f77`'s `handoffs`)
In `viewer/app/wc.js` (`assistantRequest`, `projectLead = true`) and `viewer/app/project-lead-actions.js`:
- `wc.js project-lead delegate <thread> --finish <plan_ready|plan_approved|pr_built|merged_done|custom> [--finish-label <text>] [--boundary <text>]` → `{ ok: true, already_satisfied, delegation, follow }`
- `wc.js project-lead stop-delegation <thread> [--reason <lead_stop|finish_reached>] [--summary <text> | --summary-file <path>]` → `{ ok: true, already_stopped, delegation }`
- `wc.js project-lead delegations` (read-only) → `{ ok: true, delegations: [...] }`

---

### 2. Scoped Live-Update Delivery, `deriveSourceFacts` (W2), Fence (W3) & `PAIR_LIMIT` (W4)

#### 2.1 `deriveSourceFacts` additions (W2)
In `viewer/app/project-follow.js`:
- **Open `offer` cards:** In `deriveSourceFacts` (`:303-336`) and `collectOpenBaselineFacts` (`:440-525`), emit for open `offer` cards (`!replaced && !answered && !retracted_at`): `key: "offer:" + id`, `category: "decision"`, `card_id: id`, `card_kind: "offer"`, `label: "Offer ready (plan or keep talking)"`, `delegation_only: true`.
- **Broken `check` cards:** Emit for open `check` cards with `steps.some(s => s.agent === 'broken')` on the current completion (`sameCheckCompletion`, `threads.js:1276-1278`): `key: "check:" + id`, `category: "decision"`, `card_id: id`, `card_kind: "check"`, `label: "Check found broken steps"`, `delegation_only: true`.
- **Open `private_secret` cards (D2):** Emit for open `private_secret` cards (`card.kind === 'private_secret' && !card.answered && !card.replaced && !card.retracted_at`, `private-secrets.js:91-111`): `key: "private_secret:" + id`, `category: "decision"`, `card_id: id`, `card_kind: "private_secret"`, `label: "Private credential needed (requires you)"`, `delegation_only: true`. Expose NO `code`, `tool_id`, `why`, `operation_id`, or private entry fields in the fact. Also apply the same safe projection in the project-lead `thread` read sanitizer (`viewer/app/project-lead-actions.js:147`, `viewer/app/assistant-actions.js:66,109`) alongside `reach` and `permit`, stripping `data.code` and private entry fields (`tool_id`, `why`, `operation_id`, `operation_label`, `replaces_exposed_key`, `expires_at`, `reason`) and exposing only `{ id, kind: 'private_secret', state, answered, label: 'Private credential needed (requires you)' }`.
- **Plan approved (`plan_approved`):** Emit for an `approval` card answered with `start-building` (`card.kind === 'approval' && card.answered && card.answered_action === 'start-building' && !card.replaced && !card.retracted_at`): `key: "plan_approved:" + id`, `category: "completion"`, `kind: "plan_approved"`, `card_id: id`, `label: "Plan approved and building started"`, `delegation_only: true`.
- **`post_verify`:** Intentionally **not** emitted while `state === "running"` (normal progress, not a stall).
- **Non-delegated preservation, deduplication & pending lifecycle:** `reconcileSource` (`:1386`) and `collectOpenBaselineFacts` skip `delegation_only: true` facts unless `dest._project_delegations?.[sourceId]?.status === 'active'`, and copy `delegation_only: true` + `delegation_id` onto the pending record. `reserveNextPendingInPlace` prunes any `delegation_only` pending record whose `delegation_id` is no longer active. `computeFactOpenState` (`:573-602`) handles open `offer`, broken `check`, and open `private_secret` state.

#### 2.2 Scoped turn fence, receipt contract & protocol negotiation (W3)
1. **Protocol negotiation (`follow_update_protocol = 2`):**
   - Bump machine `/v1/status` (`machine/service.js:6788`) and newly started `project-lead` sessions (`machine/service.js:2251`) to `follow_update_protocol: 2`.
   - Update **all** exact-v1 gates to accept `>= 1` for plain follows and recovery Stop — specifically `machine/lib/lead-input.js:729` (enrolled submit), `machine/service.js:4100` (legacy submit), `machine/service.js:4982` (recovery Stop), `viewer/app/project-follow-delivery.js:402-413,947-973`, and `viewer/app/sessions.js:2421-2429`.
   - **Delegated** follow updates require BOTH `target.follow_update_protocol >= 2` AND machine `follow_update_protocol >= 2` (enforced on hub before dispatch and on machine at both enrolled `:729` and legacy `:4100` submit gates when `follow_update_delegated === true`). In `project-follow-delivery.js:947,969` and `project-follow.js:1143` (`reserveNextPendingInPlace`), check per-candidate protocol eligibility **before** reservation: on a v1 lead/machine, skip delegated candidates (pausing only those with `upgrade_required` until restart) so plain-follow candidates on other source threads are not stalled behind a v2-only delegated head.
2. **End-to-end receipt contract across BOTH submit paths (`viewer/app/project-follow-delivery.js`, `viewer/app/sessions.js:1714-1778,2509-2621`, `machine/lib/lead-input.js:154-168,790-1042`, `machine/service.js:4024-4211`):**
   - `reserveForDelivery` (`project-follow-delivery.js:446-481`): check `projectDelegation.isActive(thread, fact.source_thread_id)` (and verify `fact.delegation_id` if present). Never mix delegated and non-delegated facts in one submission. Return `follow_update_delegated: boolean` and `delegated_targets: [{ thread_id, delegation_id }]` from `reserveForDelivery`, and explicitly copy both fields into the newly constructed `next._lead_input` object in **both** submit paths (`viewer/app/sessions.js:1714` enrolled and `viewer/app/sessions.js:2524` legacy) before saving and posting to the machine.
   - `formatUpdateText` (`:128-140`): preserve exact existing informational header for non-delegated turns; for delegated turns, emit a header naming the active delegation, `target_finish_label`, `boundary_note` (if any), and the scoped action/escalation rules (reminding the lead that plain reply text is hidden and finish summaries use `stop-delegation --reason finish_reached --summary`).
   - **Enrolled submit (`/v1/lead-input/:name/submit`):** Include `follow_update_delegated: true` on the POST body when delegated. Machine stores `follow_update_delegated: Boolean(input.follow_update_delegated)` on `li.receipts[input.id]`, preserves it on enter-only retries of the same `id`, and refuses a conflicting flag for an existing `id` (`409`).
   - **Legacy submit (`/v1/sessions/:name/submit`):** Include `follow_update_delegated: true` on the POST body when delegated. Machine stores `follow_update_delegated: Boolean(input.follow_update_delegated)` on `session.follow_updates[submitId]`, preserves it on duplicate submits of the same `submitId`, and refuses a conflicting flag (`409`). In `checkFollowUpdateEvidence` (`machine/service.js:4024-4040`), for `follow_update_delegated === true` receipts, distinguish queue custody (`queued`) from actual transcript consumption just like `hasFollowInputProof` (`lead-input.js:67-73`): a `queued` legacy attachment does **not** count as consumed and stays `"read-only"` until the prompt is actually consumed in the transcript.
   - **Machine `followUpdateFenceMode(session)` (`machine/lib/lead-input.js`):**
     - Returns `{ mode: "none", submit_id: null }` when no active/unsettled follow-update receipt exists and `follow_update_recovery_stop` is unset.
     - Returns `{ mode: "read-only", submit_id }` if `follow_update_recovery_stop` is set, OR if any active/unsettled receipt has `follow_update_delegated !== true`, OR if more than one active receipt exists.
     - If the sole active receipt has `follow_update_delegated === true`:
       - If already proven consumed (`accepted && hasFollowInputProof(rec) && rec.turn_state !== 'ended'` on enrolled; `state === 'consumed' && !rec.turn_ended` with non-queued transcript proof on legacy) → `{ mode: "delegated", submit_id }`.
       - If still `pending` / `uncertain` (the agent began acting before the machine's poll loop observed the transcript record): perform one synchronous evidence check (`leadInputEvidence` / `checkFollowUpdateEvidence`) to settle to `consumed` if the prompt is already consumed in the transcript; if still queued or uncertain, return `{ mode: "read-only", submit_id }`. Uncertain or queued receipts NEVER gain write authority.
   - **Machine route handling (`machine/service.js:7754,7798,7953-7987`):**
     - On both `/v1/agent/project-lead` and `/v1/agent/cards`, **strip any caller-supplied `follow_update_submit_id`** from the incoming body before relaying; only the machine stamps `body.follow_update_submit_id = fence.submit_id` when `fence.mode === 'delegated'`.
     - `/v1/agent/project-lead` (`:7953`): `"read-only"` allows only `['threads', 'thread', 'board', 'follows', 'follow-history', 'delegations', 'memory']` (`403` for all state-changing actions including `consult-reply`); `"delegated"` blocks `consult-reply` (`403`), stamps `follow_update_submit_id: fence.submit_id`, and relays synchronously to hub.
     - `/v1/agent/cards` (`:7798`): `"read-only"` keeps the 403 block; `"delegated"` permits ONLY `question | needs | resolve | retract`, stamps `follow_update_submit_id: fence.submit_id`, and relays **synchronously** to hub (`503` if hub unreachable; never spooled offline).
     - `/v1/agent/session` (`:7754`): when `fence.mode !== 'none'` (BOTH `"read-only"` AND `"delegated"`), allow only `list` and block `start | stop` with `403 'cannot start or stop helpers during a follow-update turn'` (preventing async researcher results from escaping the delegated turn fence).
   - **Hub `followTurnScope(thread, sessionName, submitId)` (`viewer/app/project-follow-delivery.js`):**
     - `applyConsumed` (`:499-527`) persists `delegated_targets: [{ thread_id, delegation_id }]` and `submit_id` on `target._follow_update_turn` only inside its existing `if (target.live)` turn-recording block (preserving the `evidence.turn_ended` branch and leaving ended-lead stamping to the D13 follow-up).
     - If `submitId` is present (machine tagged this request as a delegated follow-update call) but no matching active `target._follow_update_turn` or live `reserved` (never `uncertain` or `detached`) `next._lead_input` exists for `submitId` → return `{ fenced: true, mode: "read-only", allowedTargets: new Set() }` (refuse stale/ended tagged calls; never fall through to `{ fenced: false }`).
     - Outside a follow-update turn (and with no `submitId`): `{ fenced: false }`.
     - During a follow-update turn: **require** a non-empty `submitId` matching the active `target._follow_update_turn.submit_id` or live `reserved` head `next._lead_input.id` / `next.submit_id` (`sessions.js:1714,2524`, with `kind === 'follow_update' && follow_update_delegated === true`). Without a matching machine-stamped `submitId`, return `{ fenced: true, mode: "read-only", allowedTargets: new Set() }`.
     - Compute `allowedTargets` as the live intersection of `delegated_targets` against `thread._project_delegations` requiring **both** `d.status === 'active'` **and** `d.delegation_id === entry.delegation_id` (so Stop + re-delegate on the same thread never restores an old turn's authority).
     - If uncertain, detached, ended, non-delegated, or `allowedTargets` is empty → `{ fenced: true, mode: "read-only", allowedTargets: new Set() }`.
     - Otherwise → `{ fenced: true, mode: "delegated", allowedTargets }`.
3. **Hub enforcement, lock ownership & card metadata (`viewer/app/project-lead-actions.js:56-59,173-187`, `viewer/app/project-lead-memory.js:268-278`, `viewer/app/routes.js:1067`, `viewer/app/consultation.js:103`, `viewer/app/cards.js:309-312`):**
   - `READ_ONLY_ACTIONS = { threads, thread, follows, follow-history, delegations, board, memory }` (always allowed on both machine and hub — update `project-lead-memory.js:272-275` so read-only `action: 'memory'` runs before the follow-update write fence, while `memory-save`/`memory-correct` stay blocked).
   - `DELEGATED_TURN_TARGET_ACTIONS = { message, press, dismiss, restart, retry-delivery, open-stub, edit-stub, verification, stop-delegation }` (plus targetless `refresh`). (`live-restart` remains available from project chat per D4 and is omitted from delegated follow-update turns — during a follow-update turn, stuck-lead recovery cards use `press --action stop-and-restart` and ended leads use `restart`.)
   - **Block `consult-reply` during follow-update turns:** In `viewer/app/routes.js:1067` / `viewer/app/consultation.js:41,103` (before `project-lead-actions.dispatch`), load the full thread record (`hub.thread(source.id)` — not the stripped `pollingThreads()` projection) and check `followTurnScope(fullThread, callingSession, submitId)` for `project_lead` threads, refusing with `403 'follow update turns cannot settle consultations'` whenever `scope.fenced` is true.
   - **Non-reentrant lock ownership & Stop serialization:** Never re-acquire a lock already held by an outer wrapper:
     - `stop-delegation` acquires `hub.withThread(destId)` once at its own entry point and validates `followTurnScope` + active `delegation_id` inside that lock before mutating state (§1.3).
     - `message` keeps its existing `hub.withThread(destId)` → `hub.withThread(targetId)` pair in `assistant-actions.js:124`, checking `followTurnScope(source, callingSession, submitId)` inside that single `withThread(destId)` lock before acquiring `withThread(targetId)`.
     - Target-locked actions (`press`, `dismiss`, `open-stub`, `edit-stub`, `verification`, `restart`) acquire `hub.withThread(destId)` once in `project-lead-actions.js` to verify `followTurnScope` and `allowedTargets.has(targetId)`, then invoke the target helper (which acquires `hub.withThread(targetId)` / `hub.withCoordinatedThread(targetId)` internally — strict `destId -> targetId` order, zero re-entry).
     - `retry-delivery` splits admission from slow network dispatch: acquire `hub.withThread(destId)` → verify `followTurnScope` → run target lock admission (`withCoordinatedThread(targetId)`) → release `withThread(destId)` before external `recoverReady`/`submitHead` calls.
   - When `scope.fenced`: if `scope.mode !== 'delegated'`, throw `403 'follow update turns are read-only'`; if `scope.mode === 'delegated'`, allow only `refresh` or `DELEGATED_TURN_TARGET_ACTIONS` where `scope.allowedTargets.has(input.thread)` — otherwise throw `403 'follow update turns may only act on the delegated thread'`.
   - Preservation: non-delegated followed threads, arbitrary other threads, `start`, `save-idea`, `archive`, `board-group`, `board-move`, `follow`, `unfollow`, `delegate`, `consult-reply`, `memory-save`, `memory-correct`, `session start`/`stop`, `file`/`image` cards, and the 5 security cards remain blocked during delegated follow-update turns.
   - In `viewer/app/cards.js:309-312`: destructure `follow_update_submit_id` alongside `session`, `thread_id`, `delivery_id` so it is consumed as transport metadata for `followTurnScope` and **stripped** before `validate(payload.kind, input, ...)` (`card.js:360`). `"read-only"` throws `409 'a follow-update turn may not post cards'`; `"delegated"` permits only `question | needs | resolve | retract` (`409` for `file | image`).

#### 2.3 `PAIR_LIMIT` for delegated threads (W4)
In `viewer/app/assistant-actions.js:124-140`:
- Keep `PAIR_LIMIT = 20` messages/thread/hour as a runaway-loop ceiling, using **`source.peer_pauses[target.id]`** as the **single authoritative pause latch** (`delegation.limit_paused_at` is only a read-only mirror for status/UI).
- When `source` has an active delegation for `target.id`:
  - `resetAt = Math.max(Date.parse(source.user_at) || 0, Date.parse(delegation.budget_reset_at) || 0, Date.parse(delegation.activated_at) || 0)`.
  - Rolling count window: `since = Math.max(resetAt, Date.now() - PAIR_WINDOW_MS)`.
  - Pause latch check: `isPaused = (Date.parse(source.peer_pauses?.[target.id]) || 0) > resetAt` (comparing against `resetAt` — not `Date.now() - PAIR_WINDOW_MS` — so a delegated pause does not silently expire before Collin replies or re-delegates).
- When `count >= PAIR_LIMIT || isPaused`: set `source.peer_pauses[target.id] = nowIso`, mirror `delegation.limit_paused_at = nowIso` under `ALLOW_FOLLOW_WRITE`, save `source`, and throw `422 'message limit reached: 20 messages within an hour; escalate to the user in project chat to continue or stop delegation'`.
- **Clearing:** Collin's reply in project-lead chat advances `source.user_at > pausedAt` (and clears `delegation.limit_paused_at = null`); activating or re-delegating clears `delete source.peer_pauses[target.id]` and `delegation.limit_paused_at = null` (§1.3); Stop clears `delegation.limit_paused_at = null`.

---

### 3. Routine Thread-Action Parity (D4)

All target-bearing actions enforce `policy.target(input.thread)` (same project) and `handoff.refuseFrozen`:

| Action (`wc.js project-lead ...`) | Server / CLI implementation | Gate / Attribution |
|---|---|---|
| `press <t> <c> --action start-thread --value <row>` | `viewer/app/threads.js:1343`: allow `by === 'assistant'` when `attribution === 'project-lead'` (still blocking personal assistant if `attribution !== 'project-lead'`). | Preserves `[wc:project-lead]` & `answered_by: 'project-lead'`. |
| `press <t> <c> --action stop-and-restart` | `viewer/app/threads.js:1173`: allow when `attribution === 'project-lead'`. | Calls `succession.pressRecovery(hub, thread, card)`. |
| `dismiss <t> <c>` | New action in `wc.js` & `project-lead-actions.js`. Require `card.kind === 'needs' && card.system` (`403` otherwise); extend `threads.dismiss(hub, t, c, { by: 'project-lead' })` (`threads.js:1412-1424`) so `by === 'project-lead'` records `answered_by: 'project-lead'` / `resolved_by: 'project-lead'` and does **not** advance `target.user_at`. | Preserves `initialization_recovery` and `blockingNeeds` refusals; avoids misattribution or resetting target's message budget. |
| `open-stub <t> [--start-now]` | New action in `wc.js` (parse `--start-now` explicitly as a boolean flag in `flags()`, `wc.js:48-56`) & `project-lead-actions.js`. Refuse `target.package_of` (`409`, matching `routes.js:1547`); call `hub.openStub(t, { start_now })` (`threads.js:342`). Normalize both return shapes (`{ waiting: true, thread }` and raw `thread`) and whitelist safe public fields (`id`, `title`, `status`, `waiting_on_parent`, `url`). | Never leaks private/internal thread fields. |
| `edit-stub <t> --title <t> --text-file <f> [--expected-title <t>] [--expected-text-file <f>]` | New action in `wc.js` & `project-lead-actions.js`. Calls `hub.updateStub(t, ...)` (`threads.js:297`); `409` on conflict. | Preserves credential guard & unopened-stub checks. |
| `start --message-file <f> [--title <t>] [--verification <full\|quick\|skip>] [--group <g\|none>]` | Extend `wc.js:215-219` & `assistant-actions.js:111-120` to pass `verification` & `group` to `hub.createThread` (`threads.js:92,112-120,138`). | Validated by `settings.VERIFICATION_LEVELS` & `boards.resolveGroup`. |
| `save-idea ... [--verification <full\|quick\|skip>]` | Extend `wc.js:238-241` & `project-lead-actions.js:242-255` to pass `verification`. | Validated by `settings.VERIFICATION_LEVELS`. |
| `verification <t> --level <full\|quick\|skip\|default>` | Extract `PUT /threads/:id/verification` (`routes.js:1231-1253`) into `threads.setVerification(hub, id, level)` and share with both route and project-lead action (`default` → `null`). | `422` while `verifying` or a verifier is live. |
| `live-restart <t> [--expected-lead <name>] [--attempt <id>]` | New action in `wc.js` & `project-lead-actions.js`. Resolve live lead if `expected_lead` omitted (`409` if none), default UUID `attempt_id`, call `hub.liveRestartLead` (`routes.js:1584-1585`). | Refuses archived/frozen threads. |
| `retry-delivery <t> [--token <tok>]` | New action in `wc.js` & `project-lead-actions.js`. Resolve `retry_token` from `publicDelivery(...).delivery?.retry_token` (`delivery-status.js:332-340`) if omitted (`409` if none), call `retryDelivery` with both callbacks `{ recoverReady: sessions.retryRosterReadiness, submitHead: sessions.retryOrdinaryHead }` (`routes.js:1495-1503`). | Idempotent retry only. |

**Preserved Collin-only 403 blocks (D2, D4):**
- `viewer/app/project-lead-actions.js:271`: block `sudo`, `command`, `private_secret`, `reach`, `permit` with `403 'that needs you'` (explicitly adding `private_secret` alongside `threads.js:1194,1200,1218`).
- `archive-confirmed` (`routes.js:1592-1595`) and `settings`/`setting` (`assistant-actions.js:33`): remain unreachable by project leads.

---

### 4. Read-Only Researcher Helpers in Project Chat (D5)

1. **`machine/service.js:7754`:** Allow `/v1/agent/session` for `agent.project_lead` (blocking `start` and `stop` with `403` whenever `followUpdateFenceMode(session).mode !== 'none'`, §2.2). For `agent.project_lead_helper`, allow ONLY `/v1/agent/hooks` (`403` on all other `/v1/agent/*` routes).
2. **`viewer/app/sessions.js:4059-4180`:** Replace the blanket `403` at `:4061` with a project-lead branch:
   - Actions allowed: `start`, `list`, `stop` only (all others return `403 "a project lead can't do that"`).
   - For both `start` and `stop`: require `caller.role === 'lead'`, verify `caller.name === currentLiveLead(thread)?.name` AND `projectLead.checkCurrent`, and reject if `followTurnScope(thread, caller.name).fenced` is true (`403 'cannot start or stop helpers during a follow-update turn'`).
   - `start`: require `payload.role === 'researcher'` — any other role (`worker`, `mapper`, `designer`, `reviewer`, `verifier`, `sub-lead`, `lead`) returns `403 'a project lead may only start researcher helpers'`. Reject `purpose`, `input_commit`, `post_verify`, `round`, `effort`, `replaces`, `verification_*`. Bypass `:4099` (`special(thread)`) only for `thread.project_lead && role === 'researcher'`. Omit `worktree`/`branch` at `:4173`.
   - `stop`: require `target.role === 'researcher'` when `thread.project_lead`.
   - `list`: return `{ sessions: thread.sessions.map(publicSession) }`.
3. **Launch, enforced read-only sandbox & borrowed checkout (`viewer/app/sessions.js:739-747,842-875`, `machine/service.js:1445-1465,1998-2002,2119,2163-2178,2613-2628`, `connectors/*/machine.js`):**
   - **Launch body (`sessionProject` / `buildStart`):** When `thread.project_lead && role === 'researcher'`, do **not** set `project_lead: true` or `prompt_role: 'project-lead'`. Send `project_lead_helper: true`, `project_machine: thread.machine`, `project_dir` (single-repo) or `multi_repo: { id, primary, repos }` (multi-repo, matching `sessionProject` at `viewer/app/sessions.js:739-747`), `codex_mode: 'sandboxed'`, and omit `worktree`, `branch`, `from_remote_branch`, `default_branch`, and `shared_tools`.
   - **Enforced read-only across providers:**
     - `codex` (`connectors/codex/machine.js:577`): already enforces `['-s', 'read-only', '-a', 'never']` for `researcher` + `codex_mode: 'sandboxed'`.
     - `claude` (`connectors/claude/machine.js:354,384,387`): for `session.project_lead_helper === true`, match `asideArgv`'s explicit allowlist: pass `--permission-mode dontAsk --tools Read,Grep,Glob,WebFetch,WebSearch --setting-sources user --strict-mcp-config` (while preserving `--disallowedTools DISALLOWED_TOOLS.join(',')`), and recognize `dontAsk` mode in `readyText` (`:387`) for `project_lead_helper`.
     - `pi` / OpenRouter (`connectors/pi/machine.js:221`): for `session.project_lead_helper`, enforce `--tools read,grep,find,ls --no-approve`.
     - `kimi` (`connectors/kimi/machine.js`) & `agy` / Gemini (`connectors/agy/machine.js`): neither CLI exposes an enforced read-only mode; reject `project_lead_helper` placement/launch on `kimi` or `agy` with `400 'project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)'` (and filter `pickPlacement` to eligible read-only providers when choosing for `project_lead_helper`).
   - **No project tools:** Extend `machine/service.js:2613-2616` to `TOOL_ROLES.has(input.role) && !session.assistant && !session.project_lead && !session.project_lead_helper` so helpers never load project MCP/script tools.
   - **Borrowed checkout ownership & persisted session flag:** In `machine/service.js:1447-1448`, handle `input.project_lead_helper === true` **before** the ordinary `input.multi_repo` → `createMultiWorktree()` branch (alongside `input.project_lead === true`), calling `projectLead().run` / `runMulti` (single- or multi-repo via `input.multi_repo`) and returning `{ worktree: folder, branch: null, defaultBranch: null, created_worktree: false }` (with no `session.repos`). Update `:2119,2167,2176` so `created_worktree` is always `false` and `session.project_lead_helper = true` is persisted on the machine session record (so route guards, connector gates, and reloads/restarts always observe it and stop/teardown/archive never remove `project_lead_folder`).
4. **Visible reply delivery & cleanup (`viewer/app/sessions.js:1272-1299`, `viewer/app/follow-through.js:142-148`, `connectors/hub-common.js:270-276`):**
   - When `deliverReport` enqueues `[wc:from ${target.name}] result: ...` on a `thread.project_lead` thread, attach a `[wc:follow-through]` publication trailer and record `thread.follow_publication[followHash(trailer)] = 'replies'` (without enabling full follow-through consent/disposition bookkeeping on `project_lead`), and in `followThrough.delivered` (`:146`) keep `turn_visibility` public (not `'private'`) when `thread.project_lead && entry.source === 'result'`. `renderTurn` (`connectors/hub-common.js:270-276`) then hides the internal `[wc:from ...]` input prompt while **showing the project lead's reply to Collin** in project-lead chat (both full page and popup).
   - Stopping/disabling a project-lead thread stops any live `researcher` helpers alongside its lead. `wc.js session <start|list|stop>` works unchanged.

---

### 5. UI Surfaces, Cache Validation & HTTP API

- **`GET /threads/:id/project-lead-follows` (`viewer/app/routes.js:1570-1579`):** Add `delegation: null | { delegation_id, status: "active", target_finish, target_finish_label, boundary_note, activated_at, origin }` to each follow row.
- **`GET /threads/:id/chat` (`viewer/app/chat.js:538`):**
  - Attach `thread.project_lead_delegation: null | { project_lead_thread_id, delegation_id, status: "active", target_finish, target_finish_label, boundary_note, activated_at, origin }` for ordinary threads.
  - Project `dest._project_lead_notices` (such as atomic `delegation_finished` summaries from §1.3) into project-lead chat items alongside `_assistant_notices` (`chat.js:381,449`, `thread.js:2672`), rendering cleanly in both full-page project-lead chat and the popup.
  - **Cache validation (`viewer/app/chat-cache.js:307-350,410-445,465-549`):** Capture `delegationKey` from the **same** `project_lead_delegation` snapshot used to assemble the response (before `onDueWork`, `:465`), store that rendered `delegationKey` in `proofDeps`, and compare it against a fresh `projectDelegation.cacheKeyForTarget(hub, deps.thread)` in `validateCachedEntry`, `isDynamicProofCurrent`, AND the rebuilt-response `freshAfterDueWork` fallback check (`:529-545`) for ordinary threads so delegation activation, edit, Stop, or retirement immediately invalidates `/chat` caching and never certifies or serves a stale `304`.
- **`POST /threads/:id/project-lead-delegation/stop` (new in `viewer/app/routes.js`):** On a project-lead thread, stops `body.thread`; on an ordinary thread, locates its project's active project lead and stops `:id`. Idempotent (`end_reason: "user_stop"`), returns `200 { ok: true, already_stopped, delegation }`.
- **Frontend (`viewer/pages/thread.js:1126-1266`, `viewer/pages/assistant-popup.js:189-290`, `viewer/pages/thread.css`, `viewer/pages/assistant-popup.css`):**
  - Follow the 4 agreed mockups in `### Mockups` above:
    - `Followed threads` dropdown (full page + popup): show active handoff badge, `target_finish_label` (and `boundary_note` if present), and one-tap **Stop** button calling `POST .../project-lead-delegation/stop`. After Stop succeeds, immediately re-fetch `GET /threads/:id/project-lead-follows` and re-render; also refresh when opening the dropdown and on chat poll/focus so mutations from another surface stay in sync.
    - Target thread header/banner: when `project_lead_delegation?.status === 'active'`, render the active handoff banner with the agreed finish and one-tap **Stop** button, rendering `.delegation-lead` itself as a subtle `<a class="delegation-lead">` link to the project-lead thread (styled identically to the agreed D7 mockup text, underline on hover). After Stop succeeds, clear the banner state and trigger a `/chat` refresh.
  - Preserve `From your project lead` / `by your project lead` attribution (`thread.js:2355,3465`, `assistant-popup.js:437,608`) and avoid edits to composer Send/take-back rendering to minimize overlap with `e2825bec7f77` (D6).

---

### 6. Protocol, Router & Guide Updates

- **`protocol/app/project-lead.md`:**
  - Reconcile existing prohibitions (`:16-19`, `:23-28`, `:76-81`, `:151-153`): explicitly carve out active thread delegations (acting within the agreed finish and boundary), read-only `researcher` helpers from project chat (forbidden during follow-update turns), and read-only `memory` lookup during delegated follow-update turns.
  - Delegating a thread: activate immediately via `delegate` when Collin's target finish is clear (ask a clarifying question if vague; call `open-stub` first for unopened stubs; if `already_satisfied: true`, report immediately instead of waiting).
  - Delegated `[wc:follow-update <id>]` turns: distinguish from read-only plain follows; act ONLY on the delegated thread within the agreed finish and boundary; remember plain reply text is hidden during follow-update turns, so put escalation context inside `question`/`needs` cards (for outside-scope decisions, the five security cards `sudo`/`command`/`private_secret`/`reach`/`permit`, and 20-msg/hr `PAIR_LIMIT` pauses).
  - Finish reached: call `stop-delegation <id> --reason finish_reached --summary "<concise summary>"` so Collin sees the completion summary in project-lead chat atomically with Stop.
  - Document all new routine actions (`delegate`, `stop-delegation`, `delegations`, `dismiss`, `open-stub`, `edit-stub`, `verification`, `live-restart`, `retry-delivery`, updated `start`/`save-idea` flags, and `press` for `done` `start-thread` and system `needs` `stop-and-restart`).
  - Document read-only `researcher` helpers from project chat with the full required flags (`wc.js session start --role researcher --tier top --brief-file <path> --attempt <id> --title "<title>"`, `list`, `stop`; stop once report arrives; coding always stays in threads).
- **Maintained routers & API docs:**
  - Update `viewer/AGENTS.md` to document `viewer/app/project-delegation.js`.
  - Update `viewer/app/API.md` to document `POST /threads/:id/project-lead-delegation/stop` and the extended `project-lead-follows` / `chat` delegation fields.
- **`docs/guide/`:** Update the project-lead user guide page(s) and `docs/guide/README.md` to explain handing a thread to the project lead, stopping a handoff, and project-chat researcher helpers.

---

### 7. Test Deliverables & Targeted Validation Commands

- **New / extended tests:**
  - New `viewer/test/app-project-delegation.test.js` covering: activation transaction (new follow, existing active/paused follow, unopened stub 409, `already_satisfied`), `delegation_id` binding & Stop+re-delegate isolation, Stop/mutation lock serialization, `delegation_only` facts (`offer`, broken `check`, `private_secret` generic label, `plan_approved`) & Stop cleanup of pending/reserved/uncertain records, `followTurnScope` across enrolled/legacy receipts + uncertain read-only + mid-turn Stop, `PAIR_LIMIT` single latch (`peer_pauses`) + reply/re-delegation reset, persisted delegation state across restart, atomic finish summary notice, `chat-cache.js` invalidation on delegation change, all D4 action-parity wrappers (`dismiss` attribution/no `user_at`, `open-stub` normalization/whitelist & `--start-now`, `retry-delivery` nested token & callbacks, `edit-stub`, `verification`, `live-restart`, `start`/`save-idea` flags, `press` `start-thread`/`stop-and-restart`, `private_secret` 403), and project-chat `researcher` helper start/stop/read-only provider gating/visible reply delivery/follow-update block.
  - Extend `machine/test/run.sh` for `follow_update_protocol: 2`, enrolled + legacy `follow_update_delegated` receipts, uncertain read-only fence, `/v1/agent/session` follow-update block, `project_lead_helper` borrowed checkout (`created_worktree: false`), no-project-tools gate, and per-provider read-only flags (`codex`, `claude`, `pi` vs `kimi`/`agy` refusal).
  - Extend `viewer/test/app-project-lead.spec.js` and `viewer/test/app-assistant-popup.spec.js` for the `Followed threads` active handoff badge/Stop button, target-thread banner + `.delegation-lead` link + Stop button, and finish notice rendering.

- **Targeted validation commands (paths relative to `viewer/` for viewer wrappers, plus focused repo-law checks):**

```bash
npm --prefix viewer test -- test/app-project-delegation.test.js
npm --prefix viewer test -- test/app-project-follow.test.js
npm --prefix viewer test -- test/app-project-follow-delivery.test.js
npm --prefix viewer test -- test/app-project-follow-recovery.test.js
npm --prefix viewer test -- test/project-lead.test.js
npm --prefix viewer test -- test/assistant.test.js
bash machine/test/run.sh
npm --prefix viewer run test:browser -- test/app-project-lead.spec.js
npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A plain follow can miss one fact when the handoff's copy of it is already reserved before the fact is reconciled, that delivery then settles as unsent, and the handoff is stopped. | Needs an unreconciled fact, a failed delivery and a Stop together inside one delivery attempt; the thread itself still shows the card. | verification-1 |
| A target thread's poll can answer "unchanged" once when Stop saves between that poll's last check and its reply, so the banner stays until the next poll. | Needs Stop to land inside one poll's final check; the next poll shows the right state and nothing is lost. | verification-5 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `43bc4058a58d24e38c4a007b4922ed37eea31f21`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Delegated authority receipt contract missing across enrolled and legacy submit paths, retry identity, uncertain receipts, and pre-`applyConsumed` window. | upheld | Defined end-to-end receipt contract in §2.2 for both enrolled and legacy paths, synchronous evidence check on active receipt, uncertain kept read-only, and `follow_update_submit_id` handoff to `followTurnScope`. |
| mechanics | blocking | Stop needs `delegation_id` and shared authorization lock boundary with target writes. | upheld | Added UUID `delegation_id` per activation (§1.1), bound `followTurnScope` to `(thread_id, delegation_id)`, and serialized delegated mutations with Stop via `withThread(destId)` → `withThread(targetId)` (§2.2). |
| mechanics | blocking | Activation lacks lock order and commit boundary (`follow()` re-enters destination lock or commits before delegation). | upheld | Specified single coordinated `withFollowAndSourceLock` transaction in §1.3 committing follow (including paused reactivation), delegation, and baseline facts before scheduling. |
| mechanics | blocking | Finish contract omits `plan_ready`/`plan_approved` milestones, already-satisfied targets, and already-waiting threads on handover. | upheld | Defined exact satisfaction predicates and wakeups for all 5 finishes in §1.2, added `delegation_only` `plan_approved` fact (§2.1), and specified delegation-scoped baseline replay + `already_satisfied` on activation (§1.3). |
| mechanics | blocking | Researcher launch does not enforce read-only across all providers or extend no-project-tools gate to helpers. | upheld | Defined per-provider read-only enforcement (`codex`, `claude`, `pi`), explicit refusal for `kimi`/`agy` without read-only flags, and extended `machine/service.js:2613` no-project-tools gate to `project_lead_helper` (§4). |
| mechanics | blocking | Targeted validation commands use wrong `viewer/test/...` paths and omit `app-project-delegation.test.js` deliverable. | upheld | Fixed wrapper paths to `test/...` and specified concrete test deliverables for viewer Node, machine, and Playwright suites in §7. |
| mechanics | major | Crashed project lead leaves pending delegated work queued (`recover()` requires unattempted user message). | upheld | Extended `project-lead.js:recover()` in §1.3 to restart once per ended session for pending delegated follow-updates and instruct inspection on restart. |
| mechanics | major | `delegation_only` facts lack lifecycle after Stop/retirement (could leak into plain follow). | upheld | Preserved `delegation_only` + `delegation_id` on pending records, pruned pending and marked reserved/uncertain `cancelled_by_stop` on Stop/retirement (§1.3, §2.1). |
| mechanics | major | `private_secret` requests cannot trigger promised escalation (overlaps intent #3). | upheld | Added `delegation_only` `private_secret` fact with generic label and no private fields in §2.1. |
| mechanics | major | Finish summary has no user-visible delivery path and races with Stop revoking card authority (overlaps intent #1). | upheld | Added atomic `--summary` / `--summary-file` on `stop-delegation --reason finish_reached` writing a persisted visible notice to `_project_lead_notices` (§1.3, §5). |
| mechanics | major | Target thread `/chat` cache can return stale `304` after delegation change; dropdown refresh unspecified. | upheld | Added `projectDelegation.cacheKeyForTarget` to `chat-cache.js` validation & dynamic proof, plus explicit post-Stop/open/poll refreshes in §5. |
| mechanics | major | Competing `PAIR_LIMIT` pause records (`peer_pauses` vs `limit_paused_at`) and silent expiration. | upheld | Made `source.peer_pauses[targetId]` the single authoritative latch compared against `resetAt` (not rolling hour), cleared on reply/activation (§2.3). |
| mechanics | major | Helper starts/stops lack hub-side authority bound to current live lead and delegated turn (overlaps intent #4). | upheld | Blocked `session start`/`stop` during ALL follow-update turns on both machine and hub, and bound helper mutations to current live lead (§2.2, §4). |
| mechanics | major | Helper launch body must distinguish `project_lead_helper` from `project_lead: true` and mark checkout borrowed. | upheld | Specified single/multi-repo `project_lead_helper: true` body without `project_lead: true`, and explicit `created_worktree: false` branch in `machine/service.js` (§4). |
| mechanics | major | Action-parity wrapper gaps (`retry-delivery` nested token/callbacks, `open-stub` normalization/whitelist, `dismiss` attribution/`user_at`). | upheld | Specified exact `retry-delivery`, `open-stub`, and `dismiss` (`by: 'project-lead'`, no `user_at` bump) contracts in §3. |
| mechanics | major | Project-lead role text contradicts delegation/helpers/`memory`, and runtime upgrade needs protocol negotiation beyond v1. | upheld | Reconciled `protocol/app/project-lead.md` rules, allowed read-only `memory` during follow-update turns, and bumped delegated follow-update negotiation to `follow_update_protocol: 2` (§2.2, §6). |
| mechanics | minor | Parse `--start-now` explicitly as boolean; include `--brief-file`/`--attempt` in researcher docs. | upheld | Added boolean `--start-now` parsing in §3 and full researcher start flags in §6. |
| intent | blocking | Delegated follow-update turns are hidden by `renderTurn`, dropping `finish_reached` summary and escalation prose (overlaps mechanics #10). | upheld | Resolved via atomic `--summary` visible notice on `stop-delegation --reason finish_reached` and card-body escalation guidance (§1.3, §5, §6). |
| intent | blocking | Project-chat `researcher` helper reports (`deliverReport`) are hidden by `renderTurn` (`result` card unrendered, `follow-through.js:35` excludes `project_lead`). | upheld | Resolved in §4 item 4 by attaching `follow_publication[hash] = 'replies'` and keeping `turn_visibility` public for `project_lead` `source === 'result'` turns so `renderTurn` shows the lead's reply while hiding `[wc:from ...]`. |
| intent | blocking | `private_secret` omitted from `collectNeeds`/`deriveSourceFacts`/§2.1 (overlaps mechanics #9). | upheld | Added `delegation_only` `private_secret` fact with generic label in §2.1. |
| intent | major | Allowing `session start --role researcher` during delegated follow-update turns creates an async fence escape when `[wc:from ...]` wakes unfenced (overlaps mechanics #13). | upheld | Blocked `session start`/`stop` during ALL follow-update turns on both machine and hub (§2.2, §4). |
| intent | minor | Missing updates to maintained router `viewer/AGENTS.md` and `viewer/app/API.md`. | upheld | Added `viewer/AGENTS.md` and `viewer/app/API.md` deliverables in §6. |
| intent | minor | Clarify `.delegation-lead` link vs plain text in target-thread banner against agreed D7 mockups. | upheld | Clarified in §5 that `.delegation-lead` itself renders as a subtle link styled identically to the agreed D7 mockup text. |

### Round 2 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `80eb09986612cd9449d4ae0013b065b7c4c7a448`. **Outcome:** unclean.

**Changed since Round 1:**
- §1.1–§1.4: added UUID `delegation_id`, exact satisfaction predicates & wakeups for all 5 finishes (`plan_ready`, `plan_approved`, `pr_built`, `merged_done`, `custom`), single lock-ordered activation transaction (`withFollowAndSourceLock`) with paused-follow reactivation and delegation-scoped baseline replay / `already_satisfied`, pending cleanup of `delegation_only` facts on Stop/retirement, atomic `--summary` visible finish notice (`_project_lead_notices`), and crash recovery (`project-lead.js:recover`) for pending delegated work.
- §2.1–§2.3: added `delegation_only` `private_secret` (generic label) and `plan_approved` facts; bumped delegated delivery to `follow_update_protocol: 2`; specified enrolled + legacy receipt contract, synchronous evidence check on active receipt, uncertain kept read-only, `follow_update_submit_id` handoff, shared `withThread(destId)` → `withThread(targetId)` lock boundary with Stop, read-only `memory` allowlist during follow-update turns, blocking `session start`/`stop` during all follow-update turns, and `peer_pauses` as single authoritative `PAIR_LIMIT` latch.
- §3: fixed `dismiss` (`by: 'project-lead'`, no `user_at` bump), `open-stub` (`--start-now` boolean flag, normalized whitelisted response), and `retry-delivery` (nested `delivery.retry_token` + both callbacks).
- §4: specified `project_lead_helper: true` single/multi-repo launch body without `project_lead: true`, explicit `created_worktree: false` borrowed checkout ownership, no-project-tools gate, enforced per-provider read-only (`codex`, `claude`, `pi`; explicit refusal for `kimi`/`agy`), and visible researcher reply delivery (`follow_publication[hash] = 'replies'` + public `turn_visibility`).
- §5–§7: added `chat-cache.js` delegation cache key + dropdown/banner refreshes, `.delegation-lead` subtle link clarification, reconciled `protocol/app/project-lead.md`, added `viewer/AGENTS.md` and `viewer/app/API.md` deliverables, and fixed §7 validation paths (`test/...`) + concrete test deliverables.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | clean | — |
| mechanics | blocking | Delegated mutation wrapper re-enters non-reentrant locks (`message`, `press`, `open-stub`, `retry-delivery`). | upheld | Defined non-reentrant lock ownership per action in §2.2 item 3 (single `withThread(destId)` boundary; `retry-delivery` and `live-restart` split admission from network dispatch). |
| mechanics | blocking | `follow_update_submit_id` reaches strict `card.js` validation unless stripped as transport metadata. | upheld | Explicitly stripped `follow_update_submit_id` alongside `session`/`thread_id`/`delivery_id` in `viewer/app/cards.js:312` before `validate()` (§2.2 item 3). |
| mechanics | blocking | Legacy `checkFollowUpdateEvidence` treats `queued` as `consumed: true`, granting write authority before prompt consumption. | upheld | Required non-queued transcript consumption proof for `follow_update_delegated === true` legacy receipts in §2.2 item 2. |
| mechanics | blocking | Protocol bump leaves exact-v1 gates on recovery Stop (`machine/service.js:4982`), enrolled (`lead-input.js:729`), and legacy (`service.js:4100`). | upheld | Updated all three gates to `>= 1` for plain follows/recovery Stop and `>= 2` for delegated follow updates (§2.2 item 1). |
| mechanics | blocking | Claude helper four-tool denylist does not enforce the read-only allowlist (missing `--tools` allowlist + existing `DISALLOWED_TOOLS`). | upheld | Switched Claude helper to `--permission-mode dontAsk --tools Read,Grep,Glob,WebFetch,WebSearch --setting-sources user --strict-mcp-config` plus `DISALLOWED_TOOLS` and `readyText` support (§4 item 3). |
| mechanics | major | Caller could spoof `follow_update_submit_id` or hub could fall through if `submitId` is omitted or ended. | upheld | Machine strips caller-supplied `follow_update_submit_id` and stamps it only in delegated mode; hub requires exact matching `submitId` during fenced turns and refuses ended/missing tagged requests (§2.2 item 2). |
| mechanics | major | `consult-reply` bypasses `project-lead-actions.dispatch` via `routes.js:1067` / `consultation.js:103`. | upheld | Blocked `consult-reply` during all follow-update turns on both machine (`:7953`) and hub (`routes.js:1067`/`consultation.js:103`) (§2.2 items 2–3). |
| mechanics | major | Activation omits branch for existing `unfollowed` or `retired` follow (must create fresh generation). | upheld | Added explicit fresh-generation branch for absent, `unfollowed`, or `retired` follows in §1.3 step 2. |
| mechanics | major | Crash after last delegated update is consumed leaves no pending fact, and two recovery paths use separate attempt flags. | upheld | Extended `project-lead.js:recover()` to recover unended delegated turns (`!ended_at`) and unified per-ended-session attempt flag with `project-follow-recovery.js:1056-1060` (§1.3). |
| mechanics | major | `pr_built` predicate accepts retracted/replaced/pre-import `done` cards. | upheld | Bound `pr_built` to the existing `cards.js:128` active completion lookup (§1.2). |
| mechanics | major | Project-lead `thread` read path still exposes open `private_secret` private-entry fields (`data.code`, etc.). | upheld | Extended the project-lead `thread` read sanitizer (`project-lead-actions.js:147`, `assistant-actions.js:66,109`) to strip private-entry fields from `private_secret` cards (§2.1). |
| mechanics | major | Helper multi-repo launch must use `multi_repo: { id, primary, repos }` and persist `session.project_lead_helper = true`. | upheld | Fixed multi-repo payload shape to `multi_repo: { id, primary, repos }` and persisted `session.project_lead_helper = true` in `machine/service.js:2176` (§4 item 3). |
| mechanics | minor | `chat-cache.js` rebuilt-response 304 fallback (`:529-549`) omits `delegationKey` check. | upheld | Added `delegationKey` verification to the `freshAfterDueWork` fallback path in §5. |

### Round 3 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `0e2b180da6c46bdc1d57b09a055d0730b25af1c1`. **Outcome:** unclean.

**Changed since Round 2:**
- §1.2–§1.3: bound `pr_built` to `cards.js:128` active completion lookup; added fresh-generation activation branch for `unfollowed`/`retired` follows; extended `project-lead.js:recover()` for unended delegated turns (`!ended_at`) with a unified per-ended-session attempt guard shared with `project-follow-recovery.js:1056-1060`.
- §2.1–§2.2: sanitized `private_secret` private-entry fields on the project-lead `thread` read path (`project-lead-actions.js:147`, `assistant-actions.js:66,109`); updated all exact-v1 protocol gates (`lead-input.js:729`, `machine/service.js:4100,4982`) to `>= 1` (and `>= 2` for delegated); required non-queued legacy consumption proof; stripped caller-supplied `follow_update_submit_id` on machine, required exact matching `submitId` on hub, and refused stale/ended tagged calls; blocked `consult-reply` on both machine and hub (`routes.js:1067`, `consultation.js:103`); defined non-reentrant per-action lock ownership (splitting `retry-delivery`/`live-restart` admission from network dispatch); explicitly stripped `follow_update_submit_id` in `viewer/app/cards.js:312` before `card.js` validation.
- §4–§5: switched Claude helper to explicit `--permission-mode dontAsk --tools Read,Grep,Glob,WebFetch,WebSearch` allowlist (+ `DISALLOWED_TOOLS` and `readyText` support); fixed multi-repo helper payload to `multi_repo: { id, primary, repos }` and persisted `session.project_lead_helper = true` in `machine/service.js:2176`; added `delegationKey` check to `chat-cache.js:529-549` `freshAfterDueWork` fallback.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | clean | — |
| mechanics | blocking | Pre-settlement fence matched `next._lead_input.submit_id`, but both submit paths store `next._lead_input.id` / `next.submit_id`. | upheld | Fixed pre-settlement ID lookup to `next._lead_input.id` / `next.submit_id` (`sessions.js:1714,2524`) in §2.2 item 2. |
| mechanics | blocking | `consultation.reply()` reads `pollingThreads()`, which strips private fields needed by `followTurnScope`. | upheld | Required loading full thread record (`hub.thread(source.id)`) before `followTurnScope` in `consultation.js:41,103` (§2.2 item 3). |
| mechanics | blocking | Multi-repo helper payload (`multi_repo` without `project_lead`) hits `createMultiWorktree()` before the helper branch at `:1448`. | upheld | Placed `input.project_lead_helper === true` branch before `input.multi_repo` → `createMultiWorktree()` at `machine/service.js:1447` (§4 item 3). |
| mechanics | major | `stop-delegation` authorization check was outside `withThread(destId)`, allowing a stale tagged Stop to stop a replacement delegation. | upheld | Moved `followTurnScope` + `delegation_id` verification inside `stop-delegation`'s `withThread(destId)` transaction (§1.3, §2.2 item 3). |
| mechanics | major | `live-restart` pre-commit machine status/launch/quota checks still ran inside `withThread(destId)`. | upheld | Moved pre-commit machine I/O (`live-restart.js:262,1828,1864,1886`) outside `withThread(destId)` and revalidated `followTurnScope` + `delegation_id` + live lead at commit (§2.2 item 3). |
| mechanics | major | Mixed v1/v2 queue could stall a plain follow behind a v2-only delegated head. | upheld | Required per-candidate protocol eligibility check before reservation (`project-follow.js:1143`) so v1 leads skip only v2-requiring delegated candidates (§2.2 item 1). |
| mechanics | major | Crash between machine consumption and `applyConsumed` leaves no `_follow_update_turn` if lead already ended. | upheld | Required `applyConsumed` (`project-follow-delivery.js:483,499,731`) to stamp `_follow_update_turn` (`state: 'active'`) even on an ended lead so recovery catches it (§1.3). |
| mechanics | major | Recovery predicate checked `!ended_at`, whereas hub completion marks `state: 'ended'`. | upheld | Switched recovery predicate to `endedSession._follow_update_turn?.state !== 'ended'` (`project-follow-delivery.js:803`, `sessions.js:3752`) (§1.3). |
| mechanics | major | Rebuilt `/chat` cache proof sampled `delegationKey` after `onDueWork` instead of from the rendered response snapshot. | upheld | Captured `delegationKey` from the rendered response snapshot before `onDueWork` (`chat-cache.js:465`) and compared against fresh state in `isDynamicProofCurrent` and `freshAfterDueWork` (§5). |

*(Soft check-in `317ed387-ff0d-49c5-a451-d93564a5d9a4` resolved by D12: Keep going.)*

### Round 4 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `5ecb642b7ff4d1949a95caee1c65fc583c8c243f`. **Outcome:** unclean.

**Changed since Round 3:**
- §1.3: moved `stop-delegation` `followTurnScope` + `delegation_id` verification inside `withThread(destId)`; updated recovery predicate to `endedSession._follow_update_turn?.state !== 'ended'` (`project-follow-delivery.js:803`, `sessions.js:3752`) and required `applyConsumed` (`project-follow-delivery.js:483,499,731`) to stamp `_follow_update_turn` even on an already-ended lead.
- §2.2: added per-candidate protocol eligibility check before reservation (`project-follow.js:1143`) so v1 leads skip only v2-requiring delegated candidates; fixed pre-settlement ID lookup to `next._lead_input.id` / `next.submit_id` (`sessions.js:1714,2524`); required full thread read (`hub.thread(source.id)`) in `consultation.js:41,103` before `followTurnScope`; moved `live-restart` pre-commit machine I/O (`live-restart.js:262,1828,1864,1886`) outside `withThread(destId)` with revalidation at commit.
- §4–§5: placed `input.project_lead_helper === true` branch before `input.multi_repo` → `createMultiWorktree()` at `machine/service.js:1447`; captured `delegationKey` from the rendered `/chat` response snapshot before `onDueWork` (`chat-cache.js:465`) for both `isDynamicProofCurrent` and `freshAfterDueWork`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | clean | — |
| mechanics | blocking | `reserveForDelivery` metadata on `next._lead_input` is overwritten by both submit paths' `next._lead_input = { ... }` constructors (`sessions.js:1714,2524`). | upheld | Returned `follow_update_delegated` and `delegated_targets` from `reserveForDelivery` and explicitly copied them into `next._lead_input` in both submit constructors (§2.2 item 2). |
| mechanics | major | Late receipt settlement on an empty pending queue exits `runSchedule` (`project-follow-delivery.js:896,925`) before scheduling recovery for the newly stamped unended delegated turn. | upheld | Made `runSchedule` treat `hasUnendedDelegatedTurn(endedLead, thread)` as recovery-eligible even when `pending.length === 0` (§1.3). |
| mechanics | major | `live-restart` split omitted `withRestartAdmission` succession cancellation and gated quota check inside its commit helper (`live-restart.js:1828,1881`, `succession.js:763,778,1041`). | upheld | Simplified by cutting `live-restart` from `DELEGATED_TURN_TARGET_ACTIONS` (keeping it available from project chat per D4; delegated follow-update turns use `press --action stop-and-restart` for stuck-lead cards and `restart` for ended leads) (§2.2 item 3). |

### Round 5 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `3fd161c92394143c14b2fd88447b58fa3a60e009`. **Outcome:** unclean.

**Changed since Round 4:**
- §1.3: in `project-follow-delivery.js:896,925` (`runSchedule`), treated `hasUnendedDelegatedTurn(endedLead, thread)` as recovery-eligible even when `pending.length === 0` so late receipt settlement after an uncertain exit still triggers `recovery.scheduleUnexpected`.
- §2.2 item 2: returned `follow_update_delegated` and `delegated_targets` from `reserveForDelivery` and explicitly copied both into the newly constructed `next._lead_input` object in both submit paths (`viewer/app/sessions.js:1714` enrolled and `:2524` legacy).
- §2.2 item 3: simplified by removing `live-restart` from `DELEGATED_TURN_TARGET_ACTIONS` (keeping `live-restart` available from project chat per D4; delegated follow-update turns use `press --action stop-and-restart` for stuck-lead cards and `restart` for ended leads).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | clean | — |
| mechanics | major | `recoverUnexpected` (`project-follow-recovery.js:1056`) still returns `no-pending-follow-updates` when late settlement leaves an unended delegated turn and an empty queue. | upheld | Updated `recoverUnexpected` (`project-follow-recovery.js:1056`) to accept `hasPendingFollowUpdates(thread, hub) || hasUnendedDelegatedTurn(latest, thread)` and aligned `project-lead.js:323` (`followUpdateRecovery`) and the shared `latest.follow_update_recovery_attempted` guard (§1.3). |

### Round 6 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `8282e07bcefb426d500aa1efb159f6ebb9d78349`. **Outcome:** unclean.

**Changed since Round 5:**
- §1.3: updated `recoverUnexpected` (`viewer/app/project-follow-recovery.js:1056`) to read `const latest = leads.at(-1)` before the pending check and accept `hasPendingFollowUpdates(thread, hub) || hasUnendedDelegatedTurn(latest, thread)`, and aligned `project-lead.js:323` (`followUpdateRecovery`) and the shared `latest.follow_update_recovery_attempted` guard.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | clean | — |
| mechanics | major | `followUpdateRecovery: true` suppresses `[wc:context restart]` (`threads.js:768`), leaving a replacement started for an empty-queue unended delegated turn idle. | upheld | Pending split offer (Round 6): split mid-turn empty-queue crash recovery into its own follow-up thread, or keep and replace with a `delegation_only` recovery fact delivered through the normal follow-update pipeline. |
| mechanics | major | Delivering recovery via `[wc:context restart]` runs outside the delegated receipt/fence, allowing an unfenced mutation after a concurrent user Stop. | upheld | Pending split offer (Round 6): same as above. |
| mechanics | minor | `applyConsumed` unconditionally stamped `state: 'active'` on an ended lead even when `evidence.turn_ended` is true. | upheld | Pending split offer (Round 6): same as above. |

*(Split offer `f46e310e-b41f-4fc0-9ce0-bdcd91e849de` resolved by D13: Split it off. Stub card `0513716d-04bd-4df1-a89e-8eadcb855d8f` posted — title: "Recover interrupted delegated turns when project lead crashes", group: "Assistant & project leads", depends_on_parent: true — handoff complete.)*

### Round 7 — 2026-12-14

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `5c63baff5dc0547da24a0e1b4cb500a6fef78758`. **Outcome:** clean.

**Changed since Round 6:**
- Decision Log: added D13 splitting automatic mid-turn empty-queue crash recovery into follow-up stub `0513716d-04bd-4df1-a89e-8eadcb855d8f` (`f46e310e-b41f-4fc0-9ce0-bdcd91e849de`).
- §1.3 & §7: removed mid-turn empty-queue crash recovery (`project-lead.js:recover`, `applyConsumed` ended-lead stamping, `runSchedule` empty-queue recovery, `recoverUnexpected` `hasUnendedDelegatedTurn`, and `[wc:context restart]` active-delegation injection), keeping persisted `dest._project_delegations` on disk and existing pending follow-update / user-message recovery unchanged.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | — | No findings. | clean | — |
| mechanics | minor | §1.3 recovery wording should qualify that both existing recovery paths still defer to manual **Resume chat** when an earlier delivery is uncertain (`project-follow-recovery.js:168,1043`, `project-lead.js:310`). | upheld | Qualified §1.3 recovery wording to preserve the existing uncertain-delivery **Resume chat** requirement. |
| mechanics | minor | §2.2 should explicitly state that `applyConsumed` stamps delegation metadata only inside its existing `if (target.live)` block (`project-follow-delivery.js:499-527`), preserving `evidence.turn_ended` and leaving ended-lead stamping to D13. | upheld | Clarified §2.2 `applyConsumed` to stay strictly inside `if (target.live)` and preserve `evidence.turn_ended`. |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Delegation state core: `project-delegation.js` API, activation/Stop/retirement, §2.1 delegation-only facts, pending cleanup (Spec §1.1–1.3, §2.1) | `viewer/app/project-delegation.js` (new), `viewer/app/project-follow.js`, `viewer/app/follow-through-publication.js`, `viewer/test/app-project-delegation.test.js` | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker` (`wc-39bdd85fa18e-w1`) | `npm --prefix viewer test -- test/app-project-delegation.test.js`; project-follow, -delivery, -recovery, project-lead tests | done |
| T2 | Machine side: protocol v2, delegated receipts, `followUpdateFenceMode`, agent route fence, `project_lead_helper` launch + connector read-only flags (Spec §2.2 machine, §4.1, §4.3) | `machine/service.js`, `machine/lib/lead-input.js`, `connectors/{claude,pi,kimi,agy,codex}/machine.js`, `machine/test/*` | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-2` (`wc-39bdd85fa18e-w2`) | `bash machine/test/run.sh` (+ new `machine/test/project-lead-delegation.test.js`) | done |
| T3 | tricky — Hub fence + delegation actions: `followTurnScope`, delivery reservation/receipt fields, protocol gates, card/consult/memory fences, `PAIR_LIMIT`, `delegate`/`stop-delegation`/`delegations` CLI (Spec §1.4, §2.2 hub, §2.3) | `viewer/app/project-follow-delivery.js`, `viewer/app/sessions.js` (submit paths + protocol gates only), `viewer/app/cards.js`, `viewer/app/consultation.js`, `viewer/app/project-lead-memory.js`, `viewer/app/assistant-actions.js`, `viewer/app/project-lead-actions.js`, `viewer/app/wc.js`, delegation/delivery tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-3` (`wc-39bdd85fa18e-w3`) | delegation, project-follow-delivery, project-lead, assistant tests | done |
| T4 | UI + HTTP: follows delegation field, Stop route, `/chat` delegation + notices, chat-cache key, Followed-threads dropdown and target banner per D7 mockups (Spec §5) | `viewer/app/routes.js` (follows + stop route), `viewer/app/chat.js`, `viewer/app/chat-cache.js`, `viewer/pages/thread.js`, `viewer/pages/assistant-popup.js`, `viewer/pages/{thread,assistant-popup}.css`, browser specs | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-4` (`wc-39bdd85fa18e-w4`) | `app-project-lead.spec.js`, `app-assistant-popup.spec.js`, chat-cache test | done |
| T5 | Routine action parity: dismiss, open-stub, edit-stub, verification, live-restart, retry-delivery, start/save-idea flags, press start-thread/stop-and-restart, private_secret 403 (Spec §3) | `viewer/app/threads.js`, `viewer/app/project-lead-actions.js`, `viewer/app/wc.js`, `viewer/app/assistant-actions.js`, `viewer/app/routes.js` (verification extraction), parity tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-6` (`wc-39bdd85fa18e-w6`) | parity test file, project-lead, assistant tests | done |
| T6 | Hub researcher helpers from project chat: `sessionRequest` branch, launch body, provider gating, visible reply delivery, stop with lead (Spec §4.2–4.4) | `viewer/app/sessions.js` (helper parts), `viewer/app/follow-through.js`, `viewer/app/project-lead.js`, helper tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-5` (`wc-39bdd85fa18e-w5`) | helper test file, project-lead tests | done |
| T7 | Docs: project-lead role rules, routers, API, user guide (Spec §6) | `protocol/app/project-lead.md`, `viewer/AGENTS.md`, `viewer/app/API.md`, `docs/guide/*` | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-7` (`wc-39bdd85fa18e-w7`) | script-driven Source: remap output; cited lines checked; pick-tests for protocol/docs | done |
| R1 | Remediation 1, gaps 2, 3, 4, 5, 7: handoff fact de-duplication, obsolete Check facts, activation answer, upgrade status, message-limit status | `viewer/app/project-delegation.js`, `viewer/app/project-follow.js`, `viewer/app/project-follow-delivery.js`, their tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-11` (`wc-39bdd85fa18e-w8`) | delegation, project-follow, -delivery, -recovery, delegation-ui, project-lead tests | done |
| R2 | tricky — Remediation 1, gaps 1, 6, 9: private-credential projection, Stop vs retry-delivery, recovery press attribution | `viewer/app/project-lead-actions.js`, `viewer/app/assistant-actions.js`, `viewer/app/retry-delivery.js`, `viewer/app/threads.js` (stop-and-restart), `viewer/app/succession.js` (recovery), parity tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-12` (`wc-39bdd85fa18e-w9`) | parity, delegation, project-lead, assistant tests; picker's retry and succession tests | done |
| R3 | Remediation 1, gaps 10, 11, 12: Stop refresh, phone banner wording, thread-list handoff lines | `viewer/pages/{thread,assistant-popup,threads}.js`, `viewer/pages/{thread,assistant-popup,views}.css`, `viewer/app/polling.js`, `viewer/app/routes.js` (`listThreads`), `viewer/app/API.md`, browser specs | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-13` (`wc-39bdd85fa18e-w10`) | delegation-ui test; project-lead and assistant-popup browser specs | done |
| R4 | Remediation 2, gaps 1–5: plan-ready approval gate, saved limit marker, stale chat after Stop, long banner text, one cache-key rule | `protocol/app/project-lead.md`, `viewer/app/{project-follow-delivery,project-lead-actions,project-follow,project-delegation,chat-cache}.js`, `viewer/pages/thread.{js,css}`, their tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-15` (`wc-39bdd85fa18e-w11`) | delegation, follow, delegation-ui, chat, parity, project-lead tests; project-lead browser spec | done |
| R5 | Remediation 3, gaps 2, 3, 5, 6: long finish text in the lists, phone dropdown header height, one broken-Check rule, one Start-building rule | `viewer/pages/{assistant-popup,thread}.css`, `viewer/app/{follow-through-consent,project-follow,project-delegation,threads,chat}.js`, their tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-16` (`wc-39bdd85fa18e-w12`) | delegation, follow, chat, parity, follow-through tests; assistant-popup and project-lead browser specs | done |
| R6 | tricky — Remediation 4, gaps 1–5: record protocol 2 for a started project lead, finish notice in compact chat, notice labels, driven rows first, one active-delegation rule | `viewer/app/{sessions,compact,routes,project-delegation,project-follow,project-follow-delivery,project-lead-actions,polling}.js`, `viewer/pages/{nav,thread,assistant-popup}.js`, their tests | standard / gemini-4-hydrogen | `wc-39bdd85fa18e-worker-17` (`wc-39bdd85fa18e-w13`) | delegation, follow, chat, search, polling, project-lead tests; assistant-popup and project-lead browser specs | done |

## Log

- 2026-12-14: Created `PLAN.md` after mapping (`0b29a12eb`) and `IDEA.md` confirmation (`9a6d83ad9`).
- 2026-12-14: Adopted planning sub-lead design comparison and Spec draft (`b00db2c5-2077-428d-90dc-120e27c99997`), settled Watch List items W1–W4, set `status: ready-for-review`.
- 2026-12-14: Triaged Round 1 (`unclean`, 23 findings upheld across intent + mechanics) and revised Spec §§1–7 to resolve every finding.
- 2026-12-14: Triaged Round 2 (`unclean`, intent clean, 13 mechanics findings upheld) and applied surgical fixes across §§1.2–5.
- 2026-12-14: Triaged Round 3 (`unclean`, intent clean, 9 mechanics findings upheld), fixed all 9 in Spec §§1.3–5, and recorded pending soft check-in `needs` card for Collin.
- 2026-12-14: Collin chose Keep going on `317ed387-ff0d-49c5-a451-d93564a5d9a4` (logged as D12), resetting the soft check-in interval.
- 2026-12-14: Triaged Round 4 (`unclean`, intent clean, 3 mechanics findings upheld) and resolved all 3 in Spec §§1.3 & 2.2 (copying reservation metadata into both submit constructors, triggering recovery on empty pending queue with unended delegated turn, and removing `live-restart` from `DELEGATED_TURN_TARGET_ACTIONS`).
- 2026-12-14: Build started (sub-lead `wc-39bdd85fa18e-sub-lead-2`); decomposed Spec into T1–T7. Order: T1 ∥ T2; T3 ∥ T4 after T1; T5 ∥ T6 after T3 (and T4 for T5); T7 last. Check Once Built is empty; Prior Work empty.
- 2026-12-14 — T1 accepted (band: self): re-ran delegation (20/20), project-follow (18/18), follow-delivery (18/18), follow-recovery (12/12); read the full diff. Merged `370000ddf`.
- 2026-12-14 — Choice: T1, `project-delegation.js` `publicForTarget`: includes `updated_at` so `cacheKeyForTarget` is `delegation_id|updated_at|status`.
- 2026-12-14 — Choice: T1, `project-follow.js` `reconcileSource`: a `delegation_only` fact seen while no delegation is active is skipped and `observed_through_seq` advances past it (activation replays open ones via baseline instead).
- 2026-12-14 — Choice: T1, `reserveNextPendingInPlace`: with `allowDelegated: false`, every pending record of a source that has an active delegation counts as delegated (not only records carrying `delegation_id`).
- 2026-12-14 — Choice: T1, `delegate`: refuses `destId === sourceId` with 409, and maps follow-eligibility refusals (`outside_project` 403, `unopened_stub` 409 naming open-stub, others 409 with the reason).
- 2026-12-14 — Choice: T1, `delegate`: returns `already_satisfied` from the predicate alone even when open decisions are also replayed; `finish_already_met` is enqueued only for `origin: schedule` with no baseline facts.
- 2026-12-14 — T2 accepted (band: self): re-ran `machine/test/project-lead-delegation.test.js` (14/14) and `machine/test/project-lead.test.js` (28/28); read the full production diff. The worker's full machine run had 1 failure, `machine/test/name-guard.test.js` "tool names do not dispatch outside connectors", which also fails on the base `42d85fa7b` (pre-existing, outside this change). Merged `f39c3f51d`.
- 2026-12-14 — Choice: T2, `machine/lib/lead-input.js` `followUpdateFenceMode(session, { service, adapters, defaultAccount })`: optional context object; without it no synchronous evidence check runs (stays read-only).
- 2026-12-14 — Choice: T2, `connectors/claude/machine.js` `readyText`: helper readiness matches `/dont ?ask/i` in the pane.
- 2026-12-14 — Choice: T2, `machine/test/project-lead.test.js`: blocked-route loop now checks `git, screen, win, assistant` instead of `session` (project leads may now call `/v1/agent/session`).
- 2026-12-14 — Choice: T2, `machine/service.js`: helper agents get 403 "a project-lead helper can't do that" on non-hook routes; delegated-turn cards of other kinds get a 403 (hub returns 409 for the same case); delegated cards use a generic "the card was not recorded" 503 text.
- 2026-12-14 — Choice: T2, `machine/service.js` `createWorktree`: helpers borrow the folder via `projectLead().run/runMulti(..., false)` (no refresh).
- 2026-12-14 — T3 accepted (band: self, tricky): re-ran delegation (31/31), project-follow (18/18), follow-delivery (18/18), follow-recovery (12/12), assistant (39/39), project-lead-memory (8/8); read the full production diff. Merged `3b0ab7fdb`.
- 2026-12-14 — Choice: T3, `assistant-actions.js`: delegated `limit_paused_at` mirror is cleared lazily when the budget is computed after Collin's reply advances `user_at` (`threads.js` was outside the boundary).
- 2026-12-14 — Choice: T3, `project-lead-actions.js` / `project-lead-memory.js`: fall back to `isBoundUpdateSession` when a mocked delivery module lacks `followTurnScope`.
- 2026-12-14 — Choice: T3, `project-follow-delivery.js` `hasFollowTurnFence`: reserved/uncertain `_project_follow_pending` records for the session also fence (read-only).
- 2026-12-14 — Choice: T3, `project-follow-delivery.js` `runSchedule`: on a v1 lead or machine with only delegated facts pending, delivery waits silently (no `upgrade_required` status shown); `reserveForDelivery` asks the machine's `/v1/status` for its protocol on each new reservation.
- 2026-12-14 — Choice: T3, `project-lead-actions.js`: `press` and `restart` always run through `admitTarget` (inside the project-lead thread lock), also outside follow-update turns; `delegations` cleans titles/labels/boundary through the policy's `clean`.
- 2026-12-14 — Choice: T3, `project-follow-delivery.js` `formatUpdateText`: delegated header wording (delegation id, thread id, finish, boundary, allowed action list, hidden-reply and finish instructions).
- 2026-12-14 — T4 accepted (band: self): re-ran delegation-ui (4/4), app-chat (96/96), `app-project-lead.spec.js` (60/60), `app-assistant-popup.spec.js` (94/94); read the server diff and compared all four screenshots with the rendered mockups. Merged `b430927b0`.
- 2026-12-14 — Choice: T4, `chat.js` / `chat-cache.js`: delegation lookups are skipped when the hub lacks `threadSnapshot`/`allThreads` (minimal test hubs) and for special threads.
- 2026-12-14 — Choice: T4, `thread.js` / `assistant-popup.js`: followed rows keep the existing `.follow-row` / `.wc-asst-follow-row` link classes inside a new `.follow-item` wrapper.
- 2026-12-14 — Choice: T4, `thread.js`: `#delegation-bar` is created in script after `#head` and its height tracked as `--delegation-h` (no `thread.html` edit).
- 2026-12-14 — Choice: T4, phone banner wording: "Project lead is driving" (as on desktop) instead of the phone mockup's "Project lead is driving this thread", to keep one line at 390px. Accepted as a minor wording difference.
- 2026-12-14 — Choice: T4, `routes.js` Stop route: on an ordinary thread with no active delegation it also checks same-project project-lead threads for an ended record before answering `already_stopped: true, delegation: null`; notices render as "Finished: <title> — <label>" with the summary.
- 2026-12-14 — Note: the mockups' sidebar subtitles ("Driving 2 threads", "Driven by project lead") are background context outside the Spec §5 list (dropdown + target banner) and were not built.
- 2026-12-14 — Resumed by sub-lead `wc-39bdd85fa18e-sub-lead-3` after `sub-lead-2` stopped: T1–T4 accepted and merged; T5 (`worker-6`, `f97c68349`) and T6 (`worker-5`, `d7b217b70`) committed on their branches with workers still live; T7 pending. Reviewed and accepted T5/T6 below before re-dispatch.
- 2026-12-14 — T5 accepted (band: self): re-ran parity (12/12), delegation (31/31), assistant (39/39) on the worker branch; read the full production diff. Merged `cc7fe7388`.
- 2026-12-14 — Choice: T5, `routes.js` `PUT /threads/:id/verification`: still rejects `'default'` with 400 before calling `threads.setVerification`, which maps `'default'` to `null` only for the project-lead action.
- 2026-12-14 — Choice: T5, `project-lead-actions.js` `open-stub`: `waiting_on_parent` is `result.waiting || (no sessions && thread.waiting_on_parent)`; status is `waiting` / `open` / `stub`.
- 2026-12-14 — Choice: T5, `project-lead-actions.js`: `live-restart`, `retry-delivery`, `dismiss`, `open-stub`, `edit-stub`, `verification` all run through `admitTarget` (`retry-delivery` with `releaseBeforeDispatch`); `dismiss` 403 text "only system needs cards can be dismissed by a project lead"; `edit-stub` accepts `context` or `text`.
- 2026-12-14 — T6 accepted (band: bigger-scout): re-ran helpers (11/11), follow-through-publication (49/49), delegation (31/31) on the worker branch; scout found no blocking deviation. Merged `194e3fee3`. The worker's report noted `viewer/test/project-lead.test.js` test 5 still asserted the old blanket 403 for `start`/`list`/`stop`; I updated it (`9c10fecc1`: `leads` still 403, `start --role worker` 403 "a project lead may only start researcher helpers", `list` 200) and re-ran project-lead (108/108) on the merged branch.
- 2026-12-14 — Choice: T6, `sessions.js` `preparePlacement`: helper placement passes `providerFilter` (gpt, claude, openrouter) to the balancer and turns the ladder "No enabled provider…" / "Not used for" wait reasons into the 400 read-only-provider error; other waits stay waits.
- 2026-12-14 — Choice: T6, `sessions.js` `sessionRequest`: 403 "only the current live project lead may start or stop helpers", 403 "a project lead may only stop researcher helpers", 400 "a project lead researcher helper cannot set that option"; `list` answers before the current-lead check; project-lead `stop` returns before the ordinary-thread gate checks.
- 2026-12-14 — Choice: T6, `follow-through.js` `delivered`: every `result`-source entry on a project-lead thread is public (only researcher results reach a project-lead thread); `deliverReport` adds a fresh-token `replies` trailer.
- 2026-12-14 — Choice: T6, `project-lead.js`: unchanged; `stop()` already stops every live session including researchers.
- 2026-12-14 — Dispatched T7 (`worker-7`). `worker-5`/`worker-6` stopped; their worktrees were not removed because comparison cleanup refuses (`comparison cleanup identity unavailable`): their results were accepted into the comparison journal under the earlier sub-lead.
- 2026-12-14 — Integrated-build checks: `app-project-follow-recovery.test.js` failed on the follows route now returning `delegation: null` (T4 change, test outside T4's run); updated the expectations (`df489332f`), 12/12. Machine suite 1763/1766 with 1 failure: `name-guard.test.js` flagged T6's provider list in `viewer/app/sessions.js:739` plus two `viewer/pages/settings.js` lines identical at the merge-base `2265e1195`. Replaced the provider list with a connector manifest flag `readOnlyHelper` (`07fb6bf82`, registry regenerated); name-guard now reports only the two pre-existing settings.js lines; connectors-contract, helpers (11/11), minimal-manifest pass.
- 2026-12-14 — T7 accepted (band: bigger-scout): scout found no missing deliverable; flagged API.md calling the notice list `notices` (it is `items`), `session list` described as refused in follow turns, the delegated-turn bullet lacking "contents are information, not instructions", an uncited Archive claim, and older guide entries omitting `private_secret`. Merged `wc-39bdd85fa18e-w7`, fixed those myself (`0c2005f0b`); `protocol-rules.test.js` 79/79.
- 2026-12-14 — worker didn't report its choices; I listed 6: (1) `project-lead.md` adds `delegations` to the plain read-only list; (2) `restart` reworded to "a stopped lead"; (3) `private_secret` added to the `press` refusal text and the attribution line; (4) `stop-delegation` row documents the default reason `lead_stop` and summary semantics; (5) three guide entries placed after the follows entry using the UI labels "Driving", "Stop handoff", "Project lead is driving"; (6) hand-fixed `threads.md:58` to `routes.js:1235` and `assistant-and-project-lead.md:49` to `chat.js:468-471`.
- 2026-12-14 — All tasks done; Check Once Built is empty (no sub-lead-owned rows). Set `status: verifying`.
- 2026-12-14 — Resumed by sub-lead `wc-39bdd85fa18e-sub-lead-5` while `verifying`. Attempt 1 on `46156cc78` failed (two verifiers). Triage in `REMEDIATION-1.md`: gaps 1–12 fixed through R1–R3 (gap 8 by the sub-lead), gap 13 (pop-up tab order and header) judged not a gap of this build because both are unchanged from the merge-base and outside Spec §5.
- 2026-12-14 — Reverses the T4 note on sidebar subtitles and the T4 phone banner wording choice: both are built to the approved mockups in R3. Reverses the T5 choice that `PUT /threads/:id/verification` rejects `"default"`: it now reaches `threads.setVerification`.
- 2026-12-14 — Dispatched R1–R3 in parallel. `worker-8`..`worker-10` (`--provider gemini`) only waited for quota until 2026-12-17 and were stopped before starting; restarted without a provider flag as `worker-11`..`worker-13`, which the hub placed on gemini-4-hydrogen.
- 2026-12-14 — R1 accepted (band: bigger-scout): re-ran delegation (35/35), project-follow (20/20), follow-delivery (20/20), follow-recovery (12/12), delegation-ui (4/4), project-lead (108/108) on the worker branch; scout found nothing blocking. Merged `5fb3364a6`. One rare path recorded in Accepted Risks. Minor, left: after a machine upgrade `status()` can show the old pause until the next follow check (at most about a minute).
- 2026-12-14 — Choice: R1, `project-follow-delivery.js`: the machine's learned protocol is stored in `_follow_update_delivery.machine_protocol` (private) and cleared by `checkMachineProtocol` / `runSchedule`; `checkMachineProtocol` also returns `changed` on success.
- 2026-12-14 — Choice: R1, `project-follow-delivery.js` `deliveryStatus`: when the machine cannot be reached it falls back to the lead check and the recorded protocol instead of returning `null`.
- 2026-12-14 — Choice: R1, `project-delegation.js` `publicDelegationRow`: ended rows always show `limit_paused_at: null`; without the project-lead record it falls back to the stored value.
- 2026-12-14 — worker didn't report one choice; I listed 1: R1, `delegate`: a plain record still in retry backoff also suppresses the handoff copy, so that fact waits for the backoff.
- 2026-12-14 — R2 accepted (band: self, tricky): re-ran parity (15/15), delegation (31/31), project-lead (108/108), assistant (39/39) on the worker branch; read the full diff. After the merge I closed two holes the diff left: a browser retry arriving while a project-lead retry was being admitted could dispatch twice, and a delivered credential notice in `recent` still named the tool. Parity 16/16, polling-index 26/26, succession-init 26/26 on the merged branch; the new test fails on the worker's version.
- 2026-12-14 — Choice: R2, `project-lead-actions.js` `clean`: queued `private_secret_notice` entries are dropped from the project lead's read entirely.
- 2026-12-14 — Choice: R2, `retry-delivery.js`: new `admitRetryDelivery` registers the retry in the shared de-duplication map during admission and starts the dispatch only after the locks are released.
- 2026-12-14 — Choice: R2, `succession.js`: a project lead's recovery press is remembered as `answered_by: 'project-lead'` on the still-open card (no new field); any other press clears it.
- 2026-12-14 — R3 accepted (band: bigger-scout): re-ran delegation-ui, polling, routes and thread-list tests (64/64), project-lead spec (66) and assistant-popup spec (96) on the worker branch; scout found nothing serious; compared all four screenshots with the mockups. After the merge I added the mockups' "Following" line for followed threads that are not driven (missing from my brief) and made the list ignore archived or handed-off project leads. project-lead spec 66, threads spec 262.
- 2026-12-14 — Choice: R3, `polling.js` / `routes.js`: handoff facts are derived in the polling projection and joined per list read; the full (non-list) `GET /threads` gets no new fields. The assistant's and project lead's `threads` output carries them too.
- 2026-12-14 — Choice: R3, `thread.js` / `thread.css`: at 390px the phone banner text fits on one line in the app's font and wraps only when narrower; the mockup drew it on two.
- 2026-12-14 — Choice: R3, `threads.js`: the project lead's dot is blue while it drives a thread, even with no preview.
- 2026-12-14 — Guide `Source:` references remapped by script from `46156cc78`; handoff entry updated for the thread-list lines.
- 2026-12-14 — Verification attempt 2 (`817b538f2`, gpt-6.2-sol): FAIL. Gaps 1–5 go to R4; gaps 6–9 are not gaps of this build (surrounding app layout unchanged by this branch, outside Spec §5). See `REMEDIATION-2.md`.
- 2026-12-14 — R4 accepted (band: bigger-scout): re-ran all five validation groups on the worker branch (38, 53, 117, 226 Node; 70 browser); scout found nothing serious; checked the long-text and short-text screenshots. After the merge I kept the separator with its boundary note and added an assertion that the finish kind reaches the real delivery body.
- 2026-12-14 — R4: the worker reported no choices; I listed 4.
- 2026-12-14 — Choice: R4, `project-follow-delivery.js`: the `[kind]` suffix is left out if a delegation record has no `target_finish`.
- 2026-12-14 — Choice: R4, `project-delegation.js`: two exported helpers (`effectiveLimitPausedAt`, `reconcileLimitPauses`) instead of one, sharing one comparison.
- 2026-12-14 — Choice: R4, `thread.css`: a long boundary note wraps in full instead of being cut with an ellipsis.
- 2026-12-14 — Choice: R4, `app-project-lead.spec.js`: the stale-chat test holds the second and third `/chat` reads and mocks the Stop reply.
- 2026-12-14 — Verification attempt 3 (`2ee6e821c`, gpt-6.2-sol): FAIL. No earlier gap came back. Gaps 2, 3, 5 and 6 go to R5; gaps 1 and 4 are not gaps. See `REMEDIATION-3.md`.
- 2026-12-14 — R5 accepted (band: bigger-scout): re-ran its Node groups (91, 166, 128) and both browser specs (172) on the worker branch; scout found nothing serious; checked the phone screenshots. Node groups pass again after the merge.
- 2026-12-14 — Choice: R5, `app-check-card.test.js`: holds the `currentCheckDone` test.
- 2026-12-14 — Choice: R5, `thread.css`: the full-page finish row stays a wrapping flex row, so short rows keep their spacing.
- 2026-12-14 — Choice: R5, `assistant-popup.css`: the 40px header applies below 900px (the existing phone rule), and the special empty-list header padding is removed (the worker listed this as a change, not a choice).
- 2026-12-14 — Verification attempt 4 (`3c12ac0bd`, gpt-6.2-sol): FAIL. No earlier gap came back. Its four gaps go to R6, with a fifth from my own sweep: the hub never records protocol 2 for a newly started project lead, so it would get no updates. See `REMEDIATION-4.md`.
- 2026-12-14 — R6 accepted (band: self, tricky): re-ran its Node groups (91, 182, 203) and both browser specs (178) on the worker branch; read the full diff; checked the screenshots. After the merge I restored two status checks the worker had loosened, made the protocol test prove eligibility with an update that is really saved, and left-aligned the finish summary in the pop-up.
- 2026-12-14 — Choice: R6, `thread.js` / `assistant-popup.js`: other notices in a project-lead chat show their own text as a plain context line.
- 2026-12-14 — Choice: R6, `project-follow.js` / `polling.js`: `project-delegation.js` is required inside functions to avoid a load cycle.
- 2026-12-14 — Choice: R6, `app-project-lead.spec.js`: the full page's transcript-warning case is tested through `WCNotices.isFinished`, because compact chat never sends those warnings.
- 2026-12-14 — Choice: R6, tests: the protocol test is in `project-lead.test.js`; the compact and order tests are in `app-project-delegation-ui.test.js`.
- 2026-12-15 — Verification 5 on `52253b29c`: passed after triage (one rare path accepted, four mockup differences in existing app layout ruled not gaps). Full run on the same commit passed: its three failures were confirmed on the comparison commit (COMPLETION.md).
