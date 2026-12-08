# Map: automatic lead follow-through

Checked against: `origin/main` (`12aa1f274`) / worktree HEAD (`8b94bf809`).
Existing `docs/maps/` checked and found stale relative to `origin/main` (`system-needs-quiet.md`, `session-submit-turns.md`, `chat-transcript-refresh.md`, `stub-lifecycle.md`); every pointer below was read directly from the current branch.

## Parent status (usable today vs. additions needed)

The parent missed-hook PR (#328, `9c796505b`) shipped turn-end timing diagnostics (`machine/lib/hook-timing.js`, `machine/test/char-hook.test.js`, `machine/test/hook-timing-lookup.test.js`) and `hook_timing` propagation through `machine/service.js` and `viewer/app/sessions.js`. It did **not** ship lead follow-through or Claude/Codex `idleTurnState` recovery.

Usable today:
- Existing `turn-ended` lifecycle, `turn_end_seq` / `min_turn_end_seq` monotonic sequence checks (`machine/service.js:2180`, `viewer/app/sessions.js:702,857`), and `delivery_id` deduplication (`viewer/app/sessions.js:837`).
- 5-second `retryQueues()` + `quiet.checkQuiet(this)` loop (`viewer/app/hub.js:121-130`) and `quiet.js` grace/stage pattern (`viewer/app/quiet.js:12-59`).
- `renderTurn()` + `stripStyleTrailer()` in `connectors/hub-common.js:19-21,103-143` used by all five connector parsers (`agy`, `claude`, `codex`, `kimi`, `pi`).
- Existing `card.js` / `cards.js` / `threads.js` card validation, `resolveCard`, `retractCard`, `pr-gate.js`, and `unanswered_start` same-attempt start resume (`viewer/app/sessions.js:322-357,1040-1041`).

Additions this plan needs:
- Lead obligation tracking, receipt IDs, trusted enqueue metadata, internal lead-only disposition card, and exact public-reply digest / workflow-evidence settlement.
- Appended trusted instruction trailer on eligible lead inputs and exact trailer stripping in `connectors/hub-common.js` (plus `chat.js` cache key invalidation).
- Durable pre-paste machine submission claims (reservation vs. dispatch-intent vs. accepted) surviving machine restart.
- Pre-launch persistence of first input for opened saved ideas / lead-created stubs and build-approval / unanswered-start / lead-replacement reconciliation.
- Child `asks` answer linkage (`answers` on `message`), `passes_on` suspension, peer-ask receiver obligations, and scoped dependency waits.

## End-to-end flow

```text
user chat / card press / openStub / child result or ask / peer ask
   |
   v
hub enqueue() -> lead.queue (no receipt_id or obligation metadata yet)
   |
   v
deliver() -> appends [wc:style] -> machine /submit (submit_id only in memory)
   |                                    |
   |                                    +--> machine acceptedSubmits in-memory Map
   |                                         (no durable pre-paste reservation/dispatch marker)
   v
lead turn ends -> turn-ended event -> turn_ended = true
   |
   +--> quiet.watched(lead) is false -> quiet.arm() no-ops -> lead sits idle
   +--> if queue empty -> isWorking() = false; no follow-through check or reminder
```

## 1. Trusted inputs, queue acknowledgement, and generation

- **Enqueue**: `enqueue(hub, thread, name, text, source, first, opts)` (`viewer/app/sessions.js:639-654`) assigns `{ id, text, source, at }` and pushes to `target.queue` and `thread.queues[name]`. User messages (`viewer/app/routes.js:1177`) use `source: 'user'`; card presses/outcomes (`viewer/app/threads.js:577,621,683,715,736,761,837,861`, `viewer/app/cards.js:474,550`) use `source: 'card'`; child results (`viewer/app/cards.js:408`, `viewer/app/sessions.js:618`) use `'result'`; child/peer messages (`viewer/app/cards.js:398`) use `'session'`; stub/restart/import contexts (`viewer/app/threads.js:292,386`) use `'context'`. No `receipt_id` or trusted card/action linkage is stored on queue items.
- **Delivery & Send now**: `canDeliver()` (`viewer/app/sessions.js:668-670`) requires `!frozen && target.live && target.ready && (target.turn_ended || midTurn) && !held(target) && target.queue?.length`. `deliver()` (`viewer/app/sessions.js:672-737`) sets `next.submit_id ||= crypto.randomUUID()` in memory only before `POST /v1/sessions/:name/submit` (`sessions.js:697-700`), and only calls `hub.save(thread)` after the machine accepts (`sessions.js:735`). `sendNow()` (`sessions.js:766-787`) calls `deliver(..., { midTurn: true })` and records `target.min_turn_end_seq` from `result.turn_end_seq` (`sessions.js:702`).
- **Turn-end generation**: `event()` (`viewer/app/sessions.js:856-997`) drops events with `payload.delivery_id` already in `thread.delivered_ids` (`sessions.js:837`), ignores stale turn ends where `payload.turn_end_seq <= target.min_turn_end_seq` (`sessions.js:857`), and sets `target.turn_ended = true` (`sessions.js:931`).
- **Quiet exclusion**: `quiet.watched(s)` (`viewer/app/quiet.js:3-5`) only watches `['worker', 'mapper', 'designer', 'sub-lead', 'reviewer', 'verifier', 'researcher']` with `s.started_by`. Leads (`role: 'lead'`, `started_by: null`) are skipped by `quiet.arm()` (`quiet.js:12`) and `quiet.checkQuiet()` (`quiet.js:32-59`). `viewer/test/app-quiet.test.js:80` asserts leads are never watched.

## 2. Durable machine submission and restart

- **Submission path**: `MachineService.submit()` (`machine/service.js:1692-1699`) serializes per-session via `this.submitQueues` and delegates to `runSubmit()` (`machine/service.js:1700-1781`).
- **Missing durability**:
  - `this.acceptedSubmits` (`machine/service.js:1704,1714-1720`) and `this.pendingPastes` (`machine/service.js:1703`) are in-memory `Map`s, lost on `MachineService` restart.
  - No pre-paste reservation vs. dispatch-intent marker is written to disk before `load-buffer`/`paste-buffer`/`send-keys Enter` (`machine/service.js:1726-1737`).
  - If `session.turn_end_seq` advances during `runSubmit()` (`machine/service.js:1761,1768`), `runSubmit` returns `{ ok: true }` without setting `session.turn_active = true`, avoiding reopening an already-ended turn in-process, but a restart before hub acknowledgement loses `acceptedSubmits`.

## 3. Existing cards/waits and exact chat evidence/rendering

- **Legitimate waits & holds**:
  - Session-wide holds: `held(target)` (`viewer/app/sessions.js:663-665`) covers `compacting`, `switching`, `permission_open`, `needs_open`, and `limited_until`. `handoff.frozen(hub, thread)` (`viewer/app/handoff.js:124`) freezes handed-off/unfinished-import threads.
  - Open user cards: `collectNeeds(thread)` (`viewer/app/status.js:6-20`) tracks unanswered/unretracted `question`, `needs`, `approval`, `reach`, `permit`, `command` (`waiting`/`starting`), and `sudo` (`waiting`). Pinned unanswered `offer` (`viewer/app/threads.js:792-795`), unanswered `check` with broken steps (`viewer/app/threads.js:749-763`), `activePostVerify(thread)` (`viewer/app/status.js:39-42`), and `command` in `running` state (`viewer/app/cards.js:524`) also represent active waits.
  - Today, `status.js` / `quiet.js` have no per-obligation dependency link; `quiet.waiting()` (`viewer/app/quiet.js:6`) checks any live child `owes_reply || awaiting_answer || waiting || queue?.length`.
- **Chat rendering & provider parsers**:
  - All five connector hub parsers (`connectors/agy/hub.js:30`, `connectors/claude/hub.js:31`, `connectors/codex/hub.js:56`, `connectors/kimi/hub.js:56`, `connectors/pi/hub.js:35`) pass parsed turns through `renderTurn(turn, thread)` (`connectors/hub-common.js:103-143`).
  - `renderTurn()` calls `stripStyleTrailer(turn.human)` (`connectors/hub-common.js:19-21`), which strips only `\n\n[wc:style]\n[\s\S]*$`. Any new appended trusted follow-through trailer will appear in human bubbles across all five connectors unless stripped in `connectors/hub-common.js` (and `viewer/app/chat.js:187` exposes `thread.sent` with `text: submitted` excluding `source === 'consultation'`).
  - `renderTurn()` hides `[wc:role]` and `[wc:from ...]` turns completely (`hub-common.js:105`), while `[wc:context switch]` returns `turn.replies` (`hub-common.js:106`) and `[wc:context stub|import|restart]` returns a context line plus `turn.replies` (`hub-common.js:107-125`).
  - `sessionChatItems()` (`viewer/app/chat.js:49-79`) caches parsed transcripts under `parsedKey = session.cli + JSON.stringify([thread.parent, thread.parent_title])` (`chat.js:53`); any new publication metadata affecting rendering must be included in `parsedKey`.
  - `consultationCall` / `foldResults` (`connectors/hub-common.js:80-99`) shows the existing pattern for hiding/rewriting internal tool calls in tool-step rendering.
- **Card CLI & validation**: `viewer/app/card.js:232-297` validates card schemas and role permissions; `viewer/app/cards.js:135-439` processes `acceptCard`; `resolvable()` (`viewer/app/card.js:306-315`) allows leads to `resolve` `needs`, `question`, and `post_verify` cards (`viewer/app/cards.js:238-245`).

## 4. First input for stub / open / restart

- **Saved ideas & stubs**: `createThread` (`viewer/app/threads.js:97-118`) creates New-thread saved ideas with `stub: true, parent: null, context: message`. `createStub` (`viewer/app/threads.js:138-171`) creates lead-authored stubs with `stub: true, parent: parent.id, context: card.summary`.
- **Opening a stub (`openStub`)**: `viewer/app/threads.js:276-294` calls `startSession()` (`threads.js:289`)—which saves the session row—and *then* calls `hub.enqueue(thread, lead.name, context, 'context', true)` (`threads.js:292`) with `[wc:context stub] ...`.
  - **Gap**: If the hub crashes between `startSession()` and `enqueue()`, `thread.sessions.length > 0` (`isUnopenedStub` at `threads.js:173-175` becomes false) and the first input is lost. `openStub` also uses `source: 'context'`, indistinguishable from passive restart/import context, and has no persisted initial-input delivery/outcome state.
- **Restart (`restartLead`)**: `viewer/app/threads.js:296-388` builds `[wc:context restart]` / `[wc:context import]` from `thread.slug`, `thread.cards`, `thread.pinned`, `thread.context` (plus `SAVED_IDEA` when `thread.stub && !thread.parent` at `threads.js:321`), and recent `thread.sent` (`threads.js:312-332`). It starts a new lead via `startSession()` (`threads.js:359-362`), moves ended leads' `queue` entries (excluding `source === 'context'`) to the new lead (`threads.js:363-382`), marks `"Sessions ended"` / `"The lead's turn failed"` cards answered (`threads.js:378-380`), and enqueues the new context (`threads.js:386`).
  - **Gap**: `restartLead` always re-emits `stub_summary` when `thread.context` is set (`threads.js:321`) without tracking whether the initial stub/saved-idea input was already delivered or handled.

## 5. Build approval, child routing, and start reconciliation

- **Build approval press**: `press()` (`viewer/app/threads.js:776-839`) handles `start-building` on `approval` cards by running `readyCheck()`, marking `card.answered = true`, unpinning `approval` and `idea`, and calling `hub.enqueue(thread, lead.name, '[card <id>] start building', 'card')` (`threads.js:837`). No thread-level accepted-approval state is persisted separately for lead replacement before launch.
- **Unanswered starts & reconciliation**: `startSession()` (`viewer/app/sessions.js:469-541`) saves the `starting` session row (`sessions.js:494-495`) *before* `startOnMachine()` (`sessions.js:529`), and only writes `session.unanswered_start` inside the `!error.status` catch (`sessions.js:534-536`). `sessionRequest()` (`viewer/app/sessions.js:1038-1041`) checks `duplicate` (`item.live`) and `unanswered` (`item.unanswered_start` -> `resumeUnanswered()`).
  - **Gap**: If the hub crashes mid-`startOnMachine`, `unanswered_start` was never persisted; `pollDead()` (`viewer/app/sessions.js:1197-1199`) treats any `item.live && item.status !== 'waiting'` missing from `/v1/sessions` as dead and calls `notifyEnded()`. Also, `retryWaiting()` (`viewer/app/sessions.js:1248-1271`) retries account-waiting sessions (`status: 'waiting'`) without revalidating whether a build approval was canceled/superseded.
- **Child & peer routing**:
  - `deliverReport()` (`viewer/app/sessions.js:606-612`) reroutes `researcher` results to the latest live `lead`/`sub-lead` if `started_by` died, whereas `cards.js:405-410` (`result`) and `sessions.js:904-906,1141-1148` (`turn-failed`, `notifyEnded`) enqueue strictly to `target.started_by`—if `started_by` (the old lead) died, notices queue on the dead session until `restartLead` moves `endedLeads` queues (`threads.js:366`).
  - `message` (`viewer/app/cards.js:317-341,395-402`) supports `asks` and `passes_on` (`cards.js:195-197`), but has no `answers` field linking to an unanswered same-thread or peer `question` ID. `views.currentStatus()` (`viewer/app/views.js:170-180`) reads `PLAN.md` `status:` for workflow stage.

## 6. PR completion, check, and stub evidence

- **PR gate & done card**: `acceptCard()` (`viewer/app/cards.js:178-186,359-386`) and `pr-gate.js:8-48` (`judgePr`, `checkPr`) validate single-repo `pr_url`+`head` or multi-repo `prs` against GitHub PR state and `post_verify` state.
- **Post-verification (`check` card)**: `cards.js:289-294` requires `check.head === currentDone(thread).head` and rejects duplicates. `press()` (`viewer/app/threads.js:671-686,749-763`) handles `post_verify` `skip` and `check` `fix`/`leave` presses.
- **Protocol completion rules (`protocol/app/lead.md`)**:
  - Step 8 (`lead.md:566-590`) & Step 10 (`lead.md:641-670+`): `full` mode requires `check` (including all-`not-tried` when local checkout cannot match) unless `post_verify` was skipped at that exact head; `two-part` with Deferred rows requires a `stub` starting `Two-part follow-up for plan <slug>.` (`lead.md:582-586,1221-1222`).
  - Missed-merge handoff (`lead.md:816,870-883`): single-repo posts dependent `stub`; multi-repo posts independent `stub` plus `needs` card if sibling PRs remain `OPEN`.
  - Step 9 After done (`lead.md:592-637`): inspects PR state (`OPEN` in-place fix, `MERGED` dependent stub, `CLOSED` report/no edit unless stub requested).

## 7. Test seams and targeted commands

Verified passing on current branch (`node --test viewer/test/app-quiet.test.js viewer/test/protocol-rules.test.js machine/test/name-guard.test.js` — 90/90 passed):
- `viewer/test/app-quiet.test.js`: uses `setup()`, `event(c, t.id, s.name, 'turn-ended')`, `card(...)`, `c.machine.sessions.get(name).submits` with `WHEELCHAIR_QUIET_GRACE_MS` / `WHEELCHAIR_QUEUE_RETRY_MS`. Line 80 (`9 lead is never watched`) pins the current lead exclusion.
- `viewer/test/app-hub.test.js`: covers `deliver`, `retryQueues`, `turn-ended`, `sendNow`, `press`, `openStub`, `restartLead`.
- `viewer/test/app-chat.test.js`: covers `connectors/*/hub.js` + `hub-common.js` transcript parsing, `[wc:style]` / `[wc:context ...]` stripping, and `chat.js` cache invalidation.
- `viewer/test/app-done-gate.test.js`: covers `done`, `check`, `post_verify`, `pr-gate.js`, and multi-repo PR completion.
- `viewer/test/protocol-rules.test.js`: validates `protocol/app/lead.md`, `cards.md`, `cards-lead.md` schemas and role rules.
- `machine/test/service.test.js` and `machine/test/agy-submit-recovery.test.js`: cover `MachineService.submit()`, `pollReadiness()`, restart persistence, and `name-guard.test.js`.

## What I did not look at

- Live tmux/CLI execution against real `claude`, `codex`, `agy`, `kimi`, or `pi` binaries.
- `viewer/pages/thread.js` client-side rendering of cards and chat items beyond server-side `chat.js` / `hub-common.js`.
- `viewer/app/packages.js` package-coordinator stopping rules beyond `assertPackageMemberStartAllowed`.
- `viewer/test/app-hub.test.js`, `viewer/test/app-chat.test.js`, `viewer/test/app-done-gate.test.js`, and `machine/test/service.test.js` execution in this mapping pass (only `app-quiet.test.js`, `protocol-rules.test.js`, and `name-guard.test.js` were run).
