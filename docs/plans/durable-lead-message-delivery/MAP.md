# Map: Durable lead message delivery

Checked against: `43ff7dd6a0daf6193ac13072a083ce24caee880d` (`origin/main`) and worktree `HEAD`.
Starting evidence: `git show c9bc40010:docs/plans/lead-account-succession/PLAN.md` and `git show edd42ec61:docs/plans/codex-missed-turn-end/PLAN.md` (both are unmerged proposals, not live code).

```text
user message / card answer / saved result
  -> enqueue on lead.queue (hub)
  -> deliver (idle gate; Send now skips idle + managed path)
       |
       +-> managed Codex lead: POST /v1/managed-turns/:name/submit
       |     | 404/501 (unguarded first try) -> fallback /v1/sessions/:name/submit
       |     | definite refusal -> clear new submit_id (Take back stays open)
       |     | ambiguous error -> keep submit_id + _managed_retry{text, style_version}
       |
       +-> other leads / Send now / restart_context: POST /v1/sessions/:name/submit
             | failure -> keep queue head; protected leads keep submit_id
             v
machine runSubmit: paste-buffer -> captureProtectedBoundary -> Enter -> recordAccepted
  -> hook turn-ended / managedRecover -> hub event() -> clear turn, deliver next
```

## Live code vs proposals

Large parts of `codex-missed-turn-end` are already live in `origin/main` (`machine/lib/managed-turns.js`, `connectors/codex/managed-turn.js`, `viewer/app/sessions.js`, `viewer/app/lead-recovery.js`). The gaps below show what is live today versus what `lead-account-succession` and `codex-missed-turn-end` still expect.

## 1. Ordinary lead queue, Send now, and card answers

- **User messages** enter `POST /threads/:id/messages` (`viewer/app/routes.js:1190-1219`), enqueue via `enqueue()` with `source: 'user'` (`viewer/app/sessions.js:700-718`), and trigger `deliver()` (`viewer/app/sessions.js:801-1022`).
- **Card answers** enter `POST /threads/:id/cards/:cardId/press` (`viewer/app/routes.js:1226-1228`), run `threads.press()` (`viewer/app/threads.js:703,746,865,885,909,984`), and enqueue with `source: 'card'`.
- **One-report-per-turn** is preserved by `deliver()`: each call pops only `target.queue[0]` on success (`viewer/app/sessions.js:935`) and sets `target.turn_ended = false` (`viewer/app/sessions.js:997`), so the next entry waits for `turn-ended` unless `alreadyHandled` (`handled_managed_generations`) or `terminalReceipt` applies (`viewer/app/sessions.js:990-996,1018-1020`).
- **Send now** (`POST /threads/:id/send-now`, `viewer/app/routes.js:1223-1225`) calls `sendNow()` (`viewer/app/sessions.js:1051-1073`), moves the user entry to the front, and calls `deliver(..., { midTurn: true })`. Because `managedEligible` requires `!midTurn` (`viewer/app/sessions.js:819`), `Send now` clears `managed_turn_generation` (`viewer/app/sessions.js:831-834`) and calls legacy `POST /v1/sessions/:name/submit`. UI eligibility is in `viewer/pages/thread.js:1627-1628`.

## 2. Saved reviewer results

- On `turn-ended` for `reviewer`, `verifier`, or `researcher`, `deliverReport()` (`viewer/app/sessions.js:633-683`) reads the report from hook payload or `chat.sessionTranscript` + `connectors.hub(cli).readReport`, appends a `result` card (`viewer/app/sessions.js:658-662`), sets `target.finished = true`, resolves the current lead via `resolveLeadRecipient()` (`viewer/app/sessions.js:672`), and enqueues `[wc:from <target.name>] result: <text>` with `source: 'result'` and `{ save: false, deliver: false }` (`viewer/app/sessions.js:674-682`).
- The enqueued result becomes durable when `event()` calls `await hub.save(thread)` (`viewer/app/sessions.js:1444`), and `deliveryTargets.add(reportTarget.name)` (`viewer/app/sessions.js:1356,1460`) triggers `deliver()` once.

## 3. Submission, rendering, and style history

- In `deliver()` (`viewer/app/sessions.js:820-830`), when `!retryState` and `target.role === 'lead' && target.live`, the hub loads `settingsStore.load(hub)` and, if `(target.style_version ?? 0) < settings.style_version`, appends `\n\n[wc:style]\nThis replaces any earlier writing style.\n${settingsStore.renderStyle(settings.style)}` to `submitted` and records `deliveredStyleVersion`.
- On retry, `managedEligible` sessions reuse `next._managed_retry.text` and `next._managed_retry.style_version` (`viewer/app/sessions.js:820-822,920-926`). Non-managed leads do not populate `_managed_retry`, so a retry after a style change re-renders from current settings.
- On submit success, `target.style_version = deliveredStyleVersion` (`viewer/app/sessions.js:954`) and `{ to, text: submitted, source, at, submit_id? }` is pushed to `thread.sent` (capped at 500 via `hub.appendSent`, `viewer/app/sessions.js:1005-1017`).
- **Gap**: `leadRecovery.markSubmittedSent()` (`viewer/app/lead-recovery.js:323-343`) pushes `entry.text` (the raw queue text without any appended `[wc:style]` block) and does not update `target.style_version`.

## 4. Replacement and Take back

- **Replacement**: Ordinary `restartLead()` (`viewer/app/threads.js:417-507`) and `live-restart.js` (`migrateEndedLeadQueues()`, `viewer/app/threads.js:388-415`) move all non-context queued entries (including entries with `submit_id`) from ended leads into the new lead's queue via `mergeQueuesByHead()` (`viewer/app/threads.js:356-376`), and list `unacknowledged_messages` in `[wc:context restart]` (`viewer/app/threads.js:338-342`).
  - **Gap**: Neither `restartLead` nor `live-restart.js` places a thread-wide delivery barrier when an unacknowledged `submit_id` exists, nor do they resolve `submit_id` against the original machine before delivering later entries. `reconcileQueuedSubmits()` (`viewer/app/lead-recovery.js:360-412`) only runs for `isProtectedLead(target)` (GPT downgrade recovery, `viewer/app/lead-recovery.js:20-28`) when `target.pending_submit_reconcile` or `target.recovery` is set (`viewer/app/sessions.js:1783-1793`).
- **Take back**: `takeBack()` (`viewer/app/sessions.js:1028-1046`) refuses with `409 'this message may already have been sent to the lead'` whenever `lead.queue[index].submit_id` is truthy (`viewer/app/sessions.js:1037`). The thread page (`viewer/pages/thread.js:1645-1647`) likewise hides **Take back** and shows `may already be sent` whenever `p.queued.submit_id` is set, rather than gating on a delivery disposition. For `managedEligible` leads, `deliver()` clears a newly assigned `submit_id` on definite pre-paste refusals (`ECONNREFUSED`, `400`, `404`, `409` guard refusals; `viewer/app/sessions.js:906-918`).

## 5. Pending terminal Enter

- Browser terminal Enter/C-m posts `POST /sessions/:name/keys` (`viewer/app/routes.js:1317-1367`) -> `machine/service.js:2397-2431` (`rawKeys`).
- On the machine, if `(keys === 'Enter' || keys === 'C-m') && hasActiveManagedState(session)` and `adapter?.managedTurnClassifyKey` exists, `rawKeys` serializes under `withSessionLock` + `withHookLock`, returns `{ ok: true, compacting, noop: true }` for an empty composer (`connectors/codex/managed-turn.js:269-275`), and otherwise calls `invalidateManagedTurn(current, 'browser_enter')` (`machine/service.js:2416-2427`).
- **Gap**: `routes.js:1333-1356` does not persist an operation ID/reservation before calling `/v1/sessions/:name/keys`, does not block `deliver()`/`sendNow()`/completion application while a key request is unresolved, deletes `target.managed_turn_generation` on any error (`routes.js:1342-1345`), and has no machine-persisted key-operation receipt or no-send fence.

## 6. Deferred genuine completion

- On the machine, `hook()` (`machine/service.js:2924-3130`) calls `correlateGenuineHook()` (`machine/service.js:3023`, `machine/lib/managed-turns.js:344-364`). If `managedTurnMatchHook` matches, `genuine_ended = true` is set and `generation` is attached to the forwarded event (`machine/service.js:3122`). If `session.managed_turn.prepared` already exists, `correlateGenuineHook` invalidates `managed_turn` (`genuine_other_turn`).
- Spooled raw events are prepared by `drainSpoolNow()` (`machine/service.js:2860-2892`) and deleted only on 2xx or moved to `rejected/events/` if ignored or 4xx.
- **Gap**: Neither machine nor hub holds a genuine `turn-ended` hook in durable pending state while input ownership is temporarily uncertain. In `viewer/app/sessions.js:1198-1207`, when `target.active_submit_id` is set on a `protectedLead`, an unrelated `turn-ended` is marked `delayedOlderTurn = true` (`effectiveStaleTurnEnd = true`) and its `delivery_id` is recorded (`viewer/app/sessions.js:1390-1392`), discarding the event.

## 7. Persistence and mixed-version boundaries

- **Hub** (`viewer/app/state.js:103-113,133-140`): atomic temp-file writes serialized per thread file; `thread.sent` capped at 500 with overflow appended to `sentPath`. Multi-step mutations serialize under `Hub.withThread` (`viewer/app/hub.js:187-196`).
- **Machine** (`machine/service.js:177-182,790,2229-2235,2278`): `sessions.json` persists `accepted_submits` (max 20 per session) and `protected_submit`/`protected_submits` **only** when `isProtectedSubmit(session, adapter)` is true (`session.role === 'lead' && typeof adapter?.submissionBoundary === 'function'`, `machine/service.js:174-176`). Other CLIs keep `acceptedSubmits` in memory only. `this.pendingPastes` (used when paste succeeds and Enter fails, `machine/service.js:2278,2325`) is also in-memory only.
- **Mixed-version boundaries**:
  - `deliver()` falls back from `POST /v1/managed-turns/:name/submit` to `POST /v1/sessions/:name/submit` only on `404 'not found'` or `501 'managed turns unsupported'` when `!guard && !retryState?.managed_ambiguous` (`viewer/app/sessions.js:861-869`).
  - `POST /v1/managed-turns/:name/recover` (`viewer/app/sessions.js:785`) and `POST /v1/sessions/:name/keys` (`viewer/app/routes.js:1335`) have no versioned key-op/recovery-event routes yet.

## 8. Relevant Codex connector boundaries

- `connectors/codex/hub.js:60`: exports `managedTurnRecovery: true` (checked by `isCodexSession()`, `viewer/app/sessions.js:278-285`).
- `connectors/codex/managed-turn.js:254-332`: `createManagedTurnHelpers({ usageFrom })` provides the 5-member `managedTurn*` group (`managedTurnBaseline`, `managedTurnClassifyKey`, `managedTurnScan`, `managedTurnPreSubmitCheck`, `managedTurnMatchHook`), using HMAC-SHA256 digests (`digestManagedText`), bound rollout records (`task_started`, `item_completed` `UserMessage`, `token_count`, `task_complete`, `turn_aborted`), and pane checks (`isCodexIdleReady`, `codexComposer`, `hasCodexOverlay`).
- `connectors/codex/machine.js:381-473`: `submissionBoundary`, `submissionOutcome`, and `onTurnEnded` (binds `codex_thread_id` and `source_transcript` on `[wc:role]`, reads `usage_offset`, extracts `model_evidence`, correlates `protected_submit`).

## Existing receipt and managed-turn mechanisms to reuse

- **Machine**: `accepted_submits` / `recordSessionSubmit` (`machine/service.js:177-182`), `GET /v1/sessions/:name/submit/:id` (`getSubmissionStatus`, `machine/service.js:2351-2380`), `this.pendingPastes` (`machine/service.js:2278,2325` — needs persistence), `machine/lib/managed-turns.js` (`managedSubmit`, `managedRecover`, `correlateGenuineHook`, `recordSuppressedTurnId`, `isTurnSuppressed`, `invalidateManagedTurn`, `hasActiveManagedState`).
- **Hub**: `leadRecovery.querySubmission`, `reconcileQueuedSubmits`, `refreshActiveSubmit`, `markSubmittedSent` (`viewer/app/lead-recovery.js:323-428` — currently gated on `isProtectedLead`), `next.submit_id`, `next._managed_retry`, `target.handled_managed_generations`, `target.managed_turn_guard` (`viewer/app/sessions.js`).

## Isolated tests for lost acknowledgment and restarts

- `viewer/test/app-codex-missed-turn-end.test.js` (isolated `Hub` + `MachineService` with fake tmux and rollout files; cases 4–8 at `:1016-1368` cover restarts, dropped submit replies, delayed guarded acks, holds, and definite-refusal Take back).
- `machine/test/codex-missed-turn-end.test.js` (isolated `MachineService`; tests 6, 8–12, 18, 20, 21, 24 cover restarts, mid-record recovery, empty Enter, guards, duplicate `submit_id`).
- `machine/test/codex-lead-recovery.test.js` (`submissionBoundary`, `correlateSubmission`, `onTurnEnded`).
- `machine/test/service.test.js:2311-2315,3820-3980` (`submit_id` dedup, `GET /v1/sessions/:name/submit/:id`, Enter failure).
- `viewer/test/app-hub.test.js:1400-1418,2710,2812-2829` (`submit_id` persistence/retry, Take back).
- `viewer/test/app-live-restart.test.js:217-239,1046-1076` (live restart & `submit_id` projection).
- `viewer/test/app-take-back.spec.js`, `viewer/test/app-send-now.spec.js` (Playwright UI specs).

## Expected interface for parent threads

- **`lead-account-succession`** (`c9bc40010:docs/plans/lead-account-succession/PLAN.md`):
  - Persist `submit_id` on the queued entry before dispatch; keep machine acceptance and turn identity recoverable across machine restart.
  - Resolve any unacknowledged `submit_id` at the queue head against the predecessor before considering succession; a receipt received after turn end consumes the queue entry while preserving idle state; an unknown submission stays bound to the predecessor (never clear its ID or move it to a candidate on timeout).
- **`codex-missed-turn-end`** (`edd42ec61:docs/plans/codex-missed-turn-end/PLAN.md`):
  - Versioned enrolled input and completion endpoints with no legacy fallback after timeout or ambiguous error.
  - Durable browser `Enter`/`C-m` operation reservation, read-only receipt reconciliation, and terminal no-send fence before Take back, reassignment, or release; block ordinary queue sends and `Send now` while unresolved.
  - Buffered draft (paste ok, Enter failed) tracked distinctly from never-pasted; retry Enter only when the exact draft is confirmed in the composer; pin rendered payload and style version across retries.
  - Thread-wide delivery barrier on lead replacement when an unresolved dispatch is tied to the original recipient, restoring original queue order if confirmed unsent.
  - Durable deferred genuine hook when input ownership is temporarily uncertain.

## What I did not look at

- `connectors/{claude,agy,kimi,pi}/machine.js` internals beyond their `submissionBoundary` absence.
- `viewer/app/live-restart.js` lines outside `settleOutgoingHold` and `style_version` handling, and `viewer/app/chat.js` transcript parsing.
- `docs/plans/lead-account-succession/IDEA.md` or `docs/plans/codex-missed-turn-end/IDEA.md` (not present on `origin/main`).
