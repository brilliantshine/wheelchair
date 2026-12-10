---
slug: message-delivery-rethink
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-10
---

# Messages to agents never stall on a wrong "still working"

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | 2026-12-10 | Unopened stub 85b10ddf4e08 (auto-press Codex "stay on current model" prompt) is the incident's actual trigger; separate fix, not an overlap | no | Settled (Log 4): left to its own thread |
| 2 | 2026-12-10 | Unopened stub 27ee29b777e4 (idle designer stall) is likely the same failure; decide whether this plan covers it and post a duplicate note | no | Settled (Log 5): Spec must cover it; mention at done |
| 3 | 2026-12-10 | Hub recorded the sub-lead's 06:21:42 turn end only at 06:30:00; cause unexplained | no | Settled (Log 6): out of scope, the backstop bounds it |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Delivery rule: keep waiting for the turn-end signal, but when the agent shows no activity for a set time, treat it as idle and deliver anyway, on every CLI. No mid-turn handover for ordinary messages. (card 22487041) | Works on every CLI with one rule and never interrupts a working agent; a missed signal costs minutes, not hours | user |
| 2 | Message typed in but never started on: put it back in the queue and type it in once more; if that also does not take, alert the sending agent and the user with a card. (card ba3fc3d6) | One retry covers a dropped paste; repeated retries risk pressing keys into whatever prompt ate the first one | user |
| 3 | Idle threshold: 5 minutes with no activity (no new CLI log output and no change on screen). (card 45c75e3a) | Comfortable margin for slow replies while keeping stalls short | user |
| 4 | The Codex "stay on current model" prompt that ate the 06:30 Enter stays with unopened stub 85b10ddf4e08; this plan does not auto-answer CLI prompts | Separate cause; this plan bounds its effect | defaulted |
| 5 | The idle-designer stall (unopened stub 27ee29b777e4) is the same failure; the Spec must cover a GPT/Codex designer that goes idle after its result, and done tells Collin that stub can be archived | Same root cause | defaulted |
| 6 | The late turn-end signal (06:21:42 seen at 06:30:00) is not investigated here | Hook fixes are out of scope (IDEA Not doing); the backstop bounds any lateness | defaulted |
| 7 | Holds that block delivery today (permission prompt open, usage-limit wait, account switch, compaction, recovery, restart holds, archive, handoff) still block it; the backstop only replaces a missing turn-end signal. The quiet-session watcher and lead follow-through treat a backstop-detected idle the same as a received turn end | Keeps existing safety holds; the incident was the missing signal, not a hold | defaulted |
| 8 | After the second failed start, the agent's queue holds (no further typing into it) until the user answers the "not picking up messages" card; dismissing it sends the message once more; a late start resolves the card | Without the hold, later messages keep typing into the same prompt; extends Decision 2's alert consistently | defaulted |
| 9 | An agent sitting at an unknown prompt or with a stuck draft for 5 minutes while messages wait gets the same card (S1.7) | Cheap and exactly the incident's trigger | defaulted |
| 10 | Start-check window 60 s of non-working time; activity sampled every 10 s; both injectable for tests | Implementation tuning inside Decisions 2 and 3 | defaulted |
| 11 | Detection runs on the machine service and reports to the hub as events; an idle end goes through the hub's normal turn-end path; leads keep their own start evidence and get only the backstop | Machine already samples panes and reads CLI logs; the shared end path gives quiet, follow-through and reports the same treatment (Decision 7); leads already have durable receipts | defaulted |
| 12 | Overlap with bfc0e1891165: keep the plan as it is. Shared work: thread.sent bounding/offload, which that thread is doing; this plan only appends to sent as today and retypes from its own ledger copy (overlap card 7cab5714-38c6-4274-967e-fd13e842031c) | Their change keeps ids, kinds, order and once-per-message append | user |
| 13 | The stuck-on-screen hold (S1.7 `prompt_hold`) does not block Send now; Send now stays the user's override | Keeps a lever Collin has today; holds ordinary delivery only | defaulted |
| 14 | The Enter that follows this same call's paste also accepts the CLI's collapsed-paste indicator; a stand-alone Enter (retry, draft case) needs the exact text | Claude, Kimi and Antigravity collapse long pastes, so a strict rule would alert on every long message | defaulted |

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

A Mermaid diagram of the flow belongs here, added by Stage 2 at approval — not while the
Spec is still churning. See `protocol/diagrams.md`.

### S0. Shape

The machine detects; the hub applies its reports via the event spool (`machine/service.js:2195`, FIFO `:3688-3700`). S1: while a session stays quiet, the machine reports `idle`/`idle-blocked` every 5 minutes and the hub ends the turn through the real turn-end code. S2: an ordinary submit to a non-lead is reserved on the hub, watched on the machine, retried at most once, else alerted. Delivery still goes only through `canDeliver` (`viewer/app/sessions.js:1133`); holds, Send now and `midTurn` unchanged; no ordinary message is typed mid-turn. No key this plan sends lands on a prompt, modal or unreadable screen (screen rule).

New code: `machine/lib/activity.js` (tracker, watches; called from `pollReadiness`, `machine/service.js:2419`) and `viewer/app/delivery-checks.js` (ledger, `settleStart`, retry-tick work). `event()` routes `idle`, `idle-blocked`, `submit-started`, `submit-unstarted` there early, like `internal_agent` (`viewer/app/sessions.js:2117`). Add both to `machine/AGENTS.md`, `viewer/AGENTS.md` and their tests to `test-support/test-map.json`.

**Reading the screen** (`observeTerminalState`): working means `run.active === true`; absent `run` is not working (`connectors/claude/machine.js:426`). `focus` is `composer`, `prompt`, `modal` or `unknown`; any other value, a missing one or a thrown call is `unknown` (`connectors/codex/managed-turn.js:535`, `connectors/kimi/machine.js:566,651`). **Empty composer**: `focus === 'composer' && composer.empty === true`. **Holding exactly T**: `focus === 'composer'` and `composer.draft_text` equals T after trimming trailing whitespace; a paste indicator never counts, except that `paste_indicator === true` also counts for the Enter that follows this same call's paste (`connectors/claude/machine.js:61,423`).

**Screen rule.** On a watched submit (S2.4) the machine reads the screen just before each key operation: the first paste, each Antigravity in-call re-paste or re-press, the retry and the final attempt. Paste only onto an empty composer; press Enter only when the composer holds exactly this text; otherwise send nothing and report the reason (`prompt` for prompt/modal, `draft`, `unknown`, `working`). The check runs before `this.submitting.add(name); this.idleSince.delete(name)` (`machine/service.js:3036`); a refused call is not activity.

### S1. Idle backstop (Decisions 1, 3, 5, 7, 9, 11)

**S1.1 Sampling.** Every 10 s (`activitySampleMs`, injectable), `pollReadiness` samples each session that is `ready`, has no `end_reason` and is not `compacting`. The hub never samples.

**S1.2 Activity** is any of: (1) the CLI's log grew (`session.source_transcript`, else `adapter.findTranscript(session, session.account_dir)`, path cached, re-looked-up at most once a minute; Codex `connectors/codex/machine.js:571`, Claude `connectors/claude/machine.js:350`, Antigravity `connectors/agy/machine.js:338`, Kimi `connectors/kimi/machine.js:276`, Pi `connectors/pi/machine.js:174`); (2) the visible-pane hash (`machine/service.js:1090`) changed after digit runs become `#`; (3) the CLI is working; (4) a key actually reached the session. In memory; a machine restart costs at most 5 more minutes.

**S1.3 Periodic verdict.** At `now - last_activity_at >= 300000` (`idleBackstopMs`) and every 300000 ms after while the quiet stretch lasts, spool the current verdict with a fresh `delivery_id`:
- **ready** (no `observeTerminalState`, i.e. Pi; or empty composer and not working): `{type:'idle', session, thread_id, pane_generation, idle_since}`.
- **blocked** (any other screen): `{type:'idle-blocked', …, reason}`, reason `prompt`, `draft` or `unknown`. No keys (Decision 4).

For an enrolled lead both add `unstarted_receipts`: receipts still `pending` with `enter_attempted` after `reconcileReceiptLocked` (`machine/lib/lead-input.js:218`) finds no evidence. On a stretch's first verdict set `turn_active = false` and `session.idle_backstop = { at, submitted_since:false }`; `turn_end_seq` untouched (`:3931-3933`).

**S1.4 Hub: applying `idle`.**
1. **Ignore** (recording `delivery_id`): duplicate `delivery_id`, stale pane generation, session not live and ready, `turn_ended` already true, `turn_started_at > idle_since`, or any hold (`switching`, `recovery`, `restart_hold`, `compacting`, `permission_open`, `needs_open`, active `limited_until`, `succession.blocksDelivery`/closed gate, frozen handoff, `_archive_input_hold`; Decision 7). Nothing is stored; the next verdict retries.
2. **Enrolled leads:** if `hasUnresolvedEnrolledReceipt` or `hasUnsettledCompletionHold` (`viewer/app/lead-input.js:121,146`), do not end the turn; see S1.5.
3. **End:** `event(hub, { type:'turn-ended', session, thread_id, pane_generation, delivery_id, end_reason:'idle' }, …)` with no `turn_end_seq`, `turn_id` or `structured_stop`, so the sequence, turn-id, replay and deferral guards stay quiet (`viewer/app/sessions.js:2147-2198`); for a protected lead with `active_submit_id` add `submission:{id, state:'done'}` (`:2216-2229`).

Effects equal a real end: `endTurn`, `deliverReport` (`:905-935`), `quiet.arm`, `followThrough.boundary`, compaction check, `deliver`. The hub sets `turn_end_reason = 'idle'` and `idle_ended_at`; every other turn end deletes `turn_end_reason`.

**S1.5 Enrolled leads.** Otherwise unchanged.
- **Accepted receipt, no completion:** a ready verdict is stable-idle evidence for the existing implicit completion (`this.hook(name, { type:'turn-ended', turn_id, source_id:'idle-backstop:<receipt id>', implicit:true, source_evidence }, { spooled:true, lockHeld:true, stableIdleTurnId: turn_id })`, locks as at `machine/service.js:2531-2595`, `:2441-2463`; `source_id` dedupes, `machine/lib/lead-input.js:1215-1222`).
- **Unstarted receipt** (in `unstarted_receipts` on either verdict): the hub posts one delivery card (S1.7): the S2.5 card on `idle`, the S1.7 card on `idle-blocked`; no hold (the receipt pin holds the queue). On dismissal of either, the retry tick calls the finalize route (`viewer/app/lead-input.js:780`) with `stable_idle_unstarted: true`. In the machine's `pending` branch (`machine/lib/lead-input.js:1111-1120`), under the lock: (1) re-run evidence; a start settles normally and the card resolves "Picked up"; (2) still pending, not working, empty composer → `unsent`, `permanent`, reason `stable_idle_no_start`; the existing handling (`viewer/app/lead-input.js:916-920`) clears the reservation, and the hub then applies this answer as a fresh `idle` verdict through S1.4, ending the stale turn so the entry goes out once more under a new id; (3) composer holds exactly the text → `buffered`, the Enter-only path (`:983-989`); (4) anything else → no change; the next verdict reposts the card. Take-back works on the now-ordinary entry (`viewer/app/sessions.js:1915`).

**S1.6 Late real end.**
- **Hub, no new turn** (`turn_end_reason === 'idle'`, `turn_started_at <= idle_ended_at`): a later `turn-ended` runs through `event()` in late mode. Applied: `delivered_ids`, the usage reading including the `reading.limited_until` quota branch (`viewer/app/sessions.js:2294-2352`), `context_tokens`, provider ids, and `deliverReport`, a no-op once `target.finished` (`:906`), so it reports only if the idle end produced none. Skipped: `endTurn`, turn timestamps, `quiet.arm`, `followThrough.boundary`. Delivery only for a report recipient; then delete `turn_end_reason`. `turn-failed` and `limit-hit` take the normal path.
- **Machine, new turn started:** a submit after an idle end sets `idle_backstop.submitted_since`. In `hook()` before `:3931`, a non-enrolled terminal `turn-ended` while that is set and the CLI is working belongs to the earlier turn: log it, do not count or forward it, clear `idle_backstop` (once per idle end). Any other terminal hook clears `idle_backstop` and proceeds as today.

**S1.7 Delivery cards.** A delivery card is a `not_taking_messages` (S2.5, S1.5) or `prompt_stuck` card. A session has at most one open; none is posted while it has a `failed` chain; an S2.5 alert first resolves an open `prompt_stuck` card ("Replaced") and deletes `prompt_hold`. On `idle-blocked`: a lead with `unstarted_receipts` follows S1.5; otherwise, with queued entries, post `addCard(thread, { kind:'needs', title:'An agent is stuck on its screen', reason:'prompt_stuck', body }, { system:true, session })` and set `target.prompt_hold = { card, reason }`, dequeuing nothing; with no queued work, ignore it. Body for `prompt`: "<name> has messages waiting, but its screen is showing a question, so nothing will be typed in. Open it from the Agents tab and answer it, then dismiss this card." `draft`: "…has unfinished text in its message box… clear or send it…". `unknown`: "…is showing something the app cannot read… check it…". Dismissal releases only the hold; if still blocked, the paste is refused (S0) and the next verdict reposts the card, at most every 5 minutes. A later `idle` resolves the card ("Cleared") and deletes the hold.

### S2. Start check (Decisions 2, 8, 10)

**S2.1 Scope.** Entries ordinary `deliver` sends via `/v1/sessions/:name/submit` (`viewer/app/sessions.js:1719-1723`) to any non-lead on every CLI (incl. sub-leads and designers). Excluded (own evidence): `midTurn`/Send now, `restart_context`, `consultation`, `_lead_input`, managed-turn submits (`:1604`). Enrolled leads: S1.5.

**S2.2 The ledger.** One record per message: `target.start_checks[chain] = { state, entry (deep copy), attempt: 1|2|'final', submit_id (current attempt), submit_ids (all attempts), card?, at }`; `chain` is attempt 1's `submit_id`. States: `reserved` (current attempt's entry at the queue head, unsettled), `watching` (dequeued, watched), `retrying` (next attempt queued), `failed` (card open; the entry exists only here). No age sweep: a record leaves only when a start on any attempt settles it, and that save adds `chain` to `target.start_settled`.

**S2.3 Dispatch.** Before the call the hub gives the head entry a `submit_id` if needed, sets the chain record `reserved` for this attempt (creating it on attempt 1) and saves; the call carries `start_check:true, chain, attempt`, and its reply goes to `settleStart`. A thrown error or a refused attempt 1 leaves the record `reserved` and the entry at the head; the next tick sends the same id. Where the existing catch clears a `submit_id` after a definite refusal (`:1801-1802`), the same save deletes the record.

**S2.4 The machine watch.** In `runSubmit` (`machine/service.js:2894`) with `start_check`:
1. **Replay:** if `session.start_watches[submit_id]` exists, answer `{ok:true, duplicate:true, start_check:<state>}` and type nothing, even when not ready.
2. **Boundary:** after the existing pre-checks, `adapter.leadInputBoundary(session, pane, {})` (Codex `connectors/codex/machine.js:596`, Claude `:482`, Antigravity `:515`, Kimi `:657`). Null (Pi, unbound transcript) → no watch, no `start_check`.
3. **Earlier attempts** (attempt 2 or final): any chain watch `started`, or fresh evidence on any of their boundaries → `{ok:true, start_check:'started', already_started:true}`.
4. **Screen rule:** paste onto an empty composer; on a retry or final attempt, a composer already holding exactly the text gets Enter only via `enter()` (`:2976`); otherwise 409 `not safe to send`, `start_check:'not_safe'`, with the reason.
5. **Persist before any key:** write `start_watches[submit_id] = { state:'watching', chain, text, boundary, pane_generation, attempt }` with `persistSessions`, then the key. The watch then owns the outcome (tmux errors included). In Antigravity's in-call loop (`:3046-3072`) each re-paste (`dropped`) and re-press (`pending-enter`) passes the screen rule first; a failed check or exhausted `submitCheck` ends the loop with `{ok:true, start_check:'watching'}` instead of 503. In-call tries are one attempt.

Each poll checks open watches with `adapter.leadInputEvidence(session, { id, text, boundary }, pane)` (Codex `connectors/codex/machine.js:612-733`, Claude `:514`, Antigravity `:529`, Kimi `connectors/kimi/machine.js:673`):
- **Started** (`accepted`/`queued`): state `started`, spool `submit-started {submit_id, chain, turn_id}`.
- **Unstarted:** 60 s (`startCheckMs`) of not-working time without a match (working time never counts): state `unstarted`, spool `submit-unstarted {submit_id, chain, reason}` once (`prompt`, `draft`, `unknown`, `no_evidence`); keep watching, and a late match still spools `submit-started`.
- **Pane replaced:** one last check on the old boundary, then `started` or `unstarted` (`pane_replaced`).

**Watches are kept until the hub confirms.** For a live session with non-empty `start_settled`, the retry tick sends `POST /v1/sessions/:name/start-settled { chains }`; the machine deletes those chains' watches, persists and answers `ok`. On 2xx, or 404 from an old machine, the hub drops them from the list. Watches otherwise go only with their session record; no timer drops one.

**S2.5 `settleStart`.** One function settles every attempt's outcome, from submit replies (including `duplicate` replays and `already_started`) and from `submit-started`/`submit-unstarted` events. It finds the record by `submit_ids`, applies the matching row in one save and ignores anything else, so replays are harmless (with `delivered_ids`, `viewer/app/sessions.js:2101`). "Dequeue" appends to `sent` (`:1808, 1893-1909`) on attempt 1 only.

| Outcome | Valid from | Effect |
|---|---|---|
| `watching` | `reserved`, current attempt | Dequeue; state `watching` |
| `started` | any state, any attempt | Dequeue if `reserved`; remove a queued later attempt of the chain; resolve its card ("Picked up"); delete the record, add the chain to `start_settled`; clear `start_hold` once no `failed` chain remains |
| `unstarted` | `reserved`/`watching`, current attempt | Dequeue if `reserved`. Attempt 1: `turn_ended = true`, `turn_end_reason = 'not_started'` without turn-end effects; requeue the stored entry at the head after unresolved pinned entries (rule of `enqueue(…, first=true)`, `:1065-1083`) with a new `submit_id` (id cache, `machine/service.js:2946`); state `retrying`. Attempt 2 or final: Alert |
| `not_safe` | `reserved`, attempt 2 or final | Dequeue; Alert |
| no `start_check` | `reserved` | Dequeue as today; delete the record |

`not_safe` on attempt 1 changes nothing (nothing typed; S1.7 covers it). Retries and final attempts add no second `sent`, `peer-log` line or designer reopen (`:1817-1823`).

**Alert** (by the hub, not the lead):
1. `addCard(thread, { kind:'needs', title:'An agent is not picking up messages', reason:'not_taking_messages', body:'<name> was sent a message but did not start on it. Its screen may be showing a question. Open it from the Agents tab and sort it out, then dismiss this card to send the message once more.' }, { system:true, session })` (pattern `viewer/app/quiet.js:31`; S1.7 rules).
2. To the sender: `[wc:from app] Your message to <name> was not picked up and the user has been told. Do not send it again: the app keeps it and sends it once more when the user clears the problem.` Sender from a new `from` field set by `cards.js` on `message` and `result` queue entries (`viewer/app/cards.js:706-712,726`), else the `[wc:from <name>]` marker; user/app/card entries get only the card.
3. State `failed` with the card; `target.start_hold` holds ordinary delivery while any `failed` chain exists.

**After it:** on dismissal (`viewer/app/threads.js:1237-1248`) the retry tick requeues the entry at the head as the chain's `final` attempt, sets `retrying` and clears `start_hold`. The final attempt passes S2.4 steps 3-4; its failure reposts the card, so each dismissal sends at most once more (Decision 8). A late start on any attempt resolves the card without resending. Chains survive pane replacement, restarts and the session ending.

**S2.6 Holds and retry eligibility.** `start_hold` and `prompt_hold` join `canDeliver`'s ordinary hold only when `!midTurn && !head.send_now_priority`; `sendNow`'s own check (`viewer/app/sessions.js:1986-1997`) does not gain them, so Send now passes both (Decision 13). `needsQueueRetry` (`:2857`, also feeding `viewer/app/thread-work.js:28`) returns true for a live target, even with an empty queue, with: a `reserved` chain; a chain whose card was answered; an answered `prompt_hold` or S1.5 card; or a non-empty `start_settled`. `retryQueues` (`:3260`) does this work before its `canDeliver` check.

### S3. Exactly once

Keys come only after a saved `reserved` record and a passing screen rule; the backstop types nothing. A watch is persisted before any key and outlives every unsettled hub record; replays return stored state untyped; a retry checks its whole chain. An entry leaves the queue only in the `settleStart` save (ledger, queue, `sent` together).

### S4. Interaction with existing paths

Enrolled lead input: only S1.5; take-back (`viewer/app/sessions.js:1915`) and Send now (`:1261`, `:1970`) untouched. Managed turns: S1 only. Keys route still marks a start on Enter (`viewer/app/routes.js:1553-1564`); the backstop ends a wrong one. quiet.js and follow-through: no code change. Results get S1 and S2; reviewer/verifier/researcher reports go through `deliverReport`; cross-thread messages land on a lead (S1). `canDeliver` gains only the two ordinary holds.

### S5. The idle designer (Decision 5) and the incident

- **Designer:** a Codex designer posts its result (`viewer/app/cards.js:720`), Stop hook missed; after 5 minutes the backstop ends the turn, `deliver` reopens it (`viewer/app/sessions.js:1819-1823`) and types the feedback; S2 retries once or alerts. At done, tell Collin stub 27ee29b777e4 can be archived.
- **Incident:** a prompt already showing refuses the paste (S0) and the next `idle-blocked` posts the stuck card; a paste a prompt eats later is `unstarted` (`prompt`) a minute on, and the retry answers 409 with no key: one card, sender told not to resend, queue held. A plain missed hook ends within about 5 minutes.

### S6. Non-goals

No hook fixes or late-signal investigation (Decision 6); no auto-answering of prompts (Decision 4); no change to the card schema or agent wording; no mid-turn handover; no start check for Pi or before a transcript is bound.

### S7. Docs

In `docs/guide/threads.md`, add a queue-section Q&A: a quiet agent gets its messages within about 5 minutes, and what the "not picking up messages" and "stuck on its screen" cards mean and how to clear each. Also update the "may be stuck" line (`:22`). Add the Q&A to the `docs/guide/README.md` index (`CONTRIBUTING.md:43`). No protocol rule changes.

### Validation

Repo law: targeted commands only; whole suites are the full run's.

- `bash machine/test/run.sh machine/test/idle-backstop.test.js` (new): still Codex → `idle` at 5 min, again every 5 min, new `delivery_id`; working → nothing; log growth delays; prompt/modal, draft, unknown → repeating `idle-blocked` with reason; refused submit keeps the tracker; Claude without `run` not working; late hook while working after a submit dropped once; enrolled accepted receipt → `idle-backstop:*` completion; `unstarted_receipts` on both verdicts; `stable_idle_unstarted` finalize → `unsent`/`buffered`/unchanged, no keys.
- `npm --prefix viewer test -- app-idle-backstop.test.js` (new): idle ends turn, delivers head; held verdict ignored, next applies incl. step 2; unresolved enrolled receipt not ended; reviewer report from transcript; quiet armed; late end: no second report/arm/delivery, reports if none, applies `limited_until`; duplicate `delivery_id` no-op; designer; incident >100 entries; lead unstarted receipt → one card on either verdict, dismissal finalizes, `unsent` ends the turn and delivers once, take-back works; `idle-blocked` then a message queues → one `prompt_stuck` card at the next verdict, hold, no dequeue, dismissal releases only the hold; no `prompt_stuck` beside a `failed` chain; alert replaces `prompt_stuck`; Send now passes both holds.
- `bash machine/test/run.sh machine/test/submit-start-check.test.js` (new): Codex `thread_settings_applied` only → `unstarted/no_evidence`; user message + `task_started` → `started`; other fakes start; working time not counted; watch persisted before paste, survives restart; replay → stored state, no paste; first paste onto prompt/modal/unknown/text → 409 `not_safe`, no keys, no watch; Antigravity modal before in-call re-key → no key, `watching`; exhausted `submitCheck` → `watching`; earlier chain attempt started → `already_started`; exact draft → Enter only; unsafe retry → 409, no keys; null boundary → no `start_check`; pane replacement → final check; watches kept past 35 min and restarts, deleted only by `start-settled`.
- `npm --prefix viewer test -- app-start-check.test.js` (new): `reserved` saved before the call; dequeue and record in one save; lost reply + hub restart then event while `reserved` → dequeued and settled once, one `sent`; replayed reply via `settleStart`; attempt 1 unstarted → new id, no second `sent`; attempt 1 started cancels queued retry; attempt 2 unstarted/`not_safe` → one card, one "Do not send it again" notice, `start_hold`; attempt 1 `not_safe` stays `reserved`; dismissal queues one final attempt in the chain; late attempt-1 start after dismissal resolves the card, removes the final; `start-settled` retried until acked; chains survive restarts; lead/Send now/restart-context/consultation: no `start_check`; old machine as today.

**Existing tests:**
- `bash machine/test/run.sh machine/test/codex-missed-turn-end.test.js machine/test/codex-stop-completion.test.js machine/test/agy-submit-recovery.test.js machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/kimi-turns.test.js machine/test/pi-guard.test.js machine/test/service.test.js`
- `bash machine/test/run.sh machine/test/name-guard.test.js`
- `npm --prefix viewer test -- app-durable-lead-delivery.test.js app-hub.test.js app-restart-queue.test.js app-state-queue.test.js app-quiet.test.js app-follow-through.test.js char-hub-dispatch.test.js`
- `npm --prefix viewer run test:browser -- app-send-now.spec.js`

## Deferred

Optional; present only in the lighter modes.

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|
| The first try starts in the sub-second gap between the machine's re-check and the retry paste, so the message arrives twice | Race inside a sub-second window (realism: rare path) | planning |
| A late hook arrives after a fast following turn and ends a later turn early | Two unlikely events; costs one early delivery, never a lost message | planning |
| Pi has no working indicator or start evidence; a long silent Pi command could look idle | Pi is legacy; start check is skipped there | planning |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| 1 | An idle Claude, Codex, Antigravity, Kimi and Pi session keeps the same digit-masked pane hash over 60 s; if one animates while idle, the backstop never fires for that CLI, which fails S1 | planning |
| 2 | Claude's pane no longer shows its working indicator when its Stop hook is delivered, so S1.6 does not drop a real turn end | planning |
| 3 | Each adapter's `leadInputCompletion` accepts the S1.5 stable-idle implicit completion for an enrolled lead whose transcript has no terminal record | planning |
| 4 | `leadInputEvidence` matches a non-lead's `[wc:from ...]`-prefixed multi-line message in Codex, Claude, Antigravity and Kimi logs | planning |
| 5 | A new machine sending the four new event types to an old hub does nothing harmful (older hub ignores them and only tries `deliver`) | planning |
| 6 | Each adapter's idle screen reads as an empty composer; otherwise that CLI gets the stuck card instead of its messages | review-round-1 |
| 7 | `draft_text` matches a multi-line `[wc:from ...]` paste in Codex, Antigravity and Kimi; otherwise the draft case alerts instead of pressing Enter | review-round-1 |
| 8 | An old machine ignores `start_check`, `retry_of` and `stable_idle_unstarted` without harm | review-round-1 |
| 9 | The collapsed-paste indicator shows within the settle time after a long paste in Claude, Kimi and Antigravity, so the first Enter is sent | review-round-2 |
| 10 | An old machine answers 404 to `start-settled` and ignores `chain`; the hub drops the list without harm | review-round-2 |

## Review Rounds

At most eight numbered rounds per thread. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `9d6729191`. **Outcome:** unclean (4 blocking, 6 major upheld).
<!-- Replace **State:** reserved with **Outcome:** clean | unclean on triage, or **State:** abandoned if discarded. -->

Written for every round, including one where the table below stays empty. The table gets a row
per finding, so a clean round would otherwise leave no record of which gate ran — which is the
round where knowing it matters most.

<!-- Before any round has completed: whole Spec in scope. After a completed round: list what changed since the last completed round's Input (saved before/after Spec reference or explicit diff, including changes in abandoned briefs and after-approval edits; for legacy plans without recorded refs, an explicit changed-sections diff from saved history). -->

**Changed since:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Enrolled leads: a pending receipt (Enter attempted, no evidence) never settles, S1.4 step 2 then ignores idle, no card: the incident on a lead (machine/lib/lead-input.js:254, viewer/app/lead-input.js:124) | upheld | Spec: stable-idle pending lead receipt gets the alert and a settle path |
| intent | minor | S2.4 retry can paste and press Enter into the prompt that ate attempt 1 | upheld | merged with mech-3 |
| intent | minor | S7 omits guide index docs/guide/README.md (CONTRIBUTING.md:43) | upheld | add index |
| intent | minor | Sender may resend after the app notice, causing a double | upheld | message text says not to resend |
| mechanics | blocking | Idle verdict consumed while a hub hold blocks it; never re-applied when the hold clears | upheld | hub keeps a pending idle and re-applies on the retry tick |
| mechanics | blocking | Lost submit response or restart: no durable reservation before input; dequeue without ledger; possible second paste | upheld | ledger reservation before submit; machine watch persisted before paste; duplicate id replays persisted outcome |
| mechanics | blocking | Retry may send Enter or paste into a prompt/modal | upheld | retry only after a fresh check shows an empty or matching composer with composer focus; else straight to alert |
| mechanics | blocking | 35-minute sweep can delete the only copy of a twice-failed entry | upheld | failed records kept until explicitly settled, across pane replacement |
| mechanics | major | S1.7 prompt alert has no ledger record; card text wrong; release undefined | upheld | separate prompt-stuck card holding the queue head; dismissal releases the hold only |
| mechanics | major | Retry index ignores pending start checks and holds with an empty queue | upheld | include them in retry eligibility |
| mechanics | major | Antigravity pre-watch 503 retries forever outside the one-retry budget | upheld | define owner and count definite pre-watch failures |
| mechanics | major | Late real end suppressed even when the idle end produced no report | upheld | report settlement independent of turn-end effects |
| mechanics | major | Late end carrying reading.limited_until skips quota hold | upheld | late end still applies quota handling |
| mechanics | minor | Started watch dropped before retry preflight can see it | upheld | keep positive outcome through retry settlement |
| mechanics | minor | focus unknown and absent run undefined | upheld | define both |
| mechanics | minor | S7 guide index (dup of intent) | upheld | as above |
| mechanics | minor | Validation omits machine/test/name-guard.test.js | upheld | add |

### Round 2 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `522f01243`. **Outcome:** unclean (4 blocking, 3 major upheld).

**Changed since Round 1:** Spec rewritten to resolve Round 1 (diff `git diff 9d6729191 522f01243 -- docs/plans/message-delivery-rethink/PLAN.md`): S0 screen-reading rules (focus unknown, absent run); S1.3 `unstarted_receipts` and quiet route; S1.4 pending idle under holds; S1.5 pending enrolled lead receipt card and finalize path; S1.6 late end applies report and quota handling; S1.7 rewritten as stuck-on-screen card with `prompt_hold`; S2.2 ledger states, no age sweep; S2.3 durable reservation before submit; S2.4 watch persisted before keys, replay, Antigravity in-call tries as one attempt; S2.5 retry only onto clean composer else 409 and alert, sender told not to resend, final attempt after dismissal; S2.6 retry eligibility; S7 guide index; Validation adds name-guard and new cases. Decision 13 added; Check Once Built 6-8 added.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Non-lead incident gets two cards (not_taking_messages then prompt_stuck), and prompt_hold blocks the final attempt | upheld | no S1.7 card or hold while a failed record or its card is open |
| intent | minor | Enrolled lead incident needs two cards and 10+ minutes: idle-blocked carries no unstarted_receipts | upheld | carry receipts on idle-blocked; S1.7 dismissal on a lead runs the S1.5 finalize |
| intent | minor | start_hold vs Send now unstated, contradicts Decision 13 reading | upheld | state Send now passes both holds |
| mechanics | minor | S1.7 cites a settled "open choice" | upheld | cite Decision 13 |
| intent | minor | S0 claims no key into a prompt, but the first paste is unchecked | upheld | merged with mech blocking 1 |
| intent | minor | Simpler hold handling: machine re-sends idle every 5 minutes while quiet, instead of pending_idle + quiet route | upheld | adopt; removes pending_idle and the route |
| mechanics | blocking | Screen check guards only retries; first watched paste and Antigravity in-call retries can act on a prompt (machine/service.js:2903-2911, 3036-3068) | upheld | safe-composer check before every watched key |
| mechanics | blocking | No settlement rule for a terminal verdict arriving while the hub record is reserved (lost reply + restart) | upheld | one settlement path for replies and events, valid from reserved |
| mechanics | blocking | 35-minute watch sweep can erase start proof while the hub reservation is unsettled; replay re-pastes | upheld | keep watches until the hub confirms settlement |
| mechanics | blocking | Dismissal deletes the failed attempt record; late start ignored; final preflight checks one watch | upheld | keep the whole attempt chain until final settlement; preflight checks every attempt |
| mechanics | major | pending_idle replay drops unstarted_receipts and skips step 3 | upheld | resolved by periodic idle re-send (no pending_idle) |
| mechanics | major | Blocked verdict before the first message queues is lost; later message waits with no card | upheld | resolved by periodic re-send of idle-blocked |
| mechanics | major | Finalizing a pending lead receipt leaves a stale turn_ended=false | upheld | finalize releases the stale turn / periodic idle ends it |

### Round 3 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `5c2e59282`. **Outcome:** unclean (2 blocking, 3 major upheld, all in S2).

**Changed since Round 2:** Spec revised to resolve Round 2 (diff `git diff 522f01243 5c2e59282 -- docs/plans/message-delivery-rethink/PLAN.md`): S0 screen rule before every key on watched submits; S1.3 periodic verdicts every 5 minutes (removed `pending_idle` and the quiet route), `unstarted_receipts` on both verdicts; S1.4 ignore-and-wait under holds; S1.5 lead unstarted receipt on either verdict and finalize ends the stale turn; S1.7 one delivery card per session; S2.2 one ledger record per message chain; S2.3 dispatch; S2.4 replay, earlier-attempt check, screen rule, watches kept until the hub sends `start-settled`; S2.5 single `settleStart` table; S2.6 Send now passes both holds, retry eligibility. Decision 14 and Check Once Built 9-10 added.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Antigravity in-call re-press for a collapsed long paste unclear under the screen rule | upheld | pending split decision |
| intent | minor | S1.7 "Cleared" can be skipped by S1.4's ignore list | upheld | resolve before ignore checks |
| intent | minor | Lost cross-reference: a turn end clears permission_open | upheld | restore clause |
| mechanics | blocking | S2.4 null-boundary fallback runs before chain and screen checks; retry after pane replacement can resend a started message | upheld | pending split decision |
| mechanics | blocking | 409 not_safe never reaches settleStart: machine client throws and drops fields (viewer/app/machine-client.js:79-81) | upheld | pending split decision |
| mechanics | major | Attempt 2 exact draft: dismissal leaves turn_ended=false, final attempt never reaches Enter-only | upheld | pending split decision |
| mechanics | major | started-from-reserved skips normal turn-start effects | upheld | pending split decision |
| mechanics | major | Ledger entry copies and watch text exposed through session projections (viewer/app/sessions.js:314-320) | upheld | pending split decision |

Reported severity is the reviewer's opinion; the lead verdict
(`upheld`/`downgraded`/`declined`/`accepted-risk`/`check-once-built`/`user-decision`) is what gates the
exit. Downgrades and declines cite evidence.

## Prior Work

Parts of the Spec already built before this plan reached Stage 3 — adopted from outside
with work already done, or left behind by an implementation run that died partway.

Stage 3 does not re-implement `pre-existing` items and does not touch their code. Stage 4
verifies them exactly as rigorously as everything else: this code has never been through
the gate, so skipping it would leave the least-trustworthy part of the change as the only
part nobody checked.

Ambiguous evidence means **not done**. A wrong "done" is a silent hole; a wrong "not done"
costs a worker one look.

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
|           | pre-existing / partial | | high / low |

`partial` items are implemented by Stage 3 — the brief names what exists so the worker
completes it instead of restarting it.

## Implementation Tasks

Filled by Stage 3. One row per worker brief.

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

- 2026-12-10, after Round 3: S2 (start check and retry) drew upheld blocking/major findings in rounds 1, 2 and 3 and nothing else did in round 3. Pending review decision: split offer for S2 (round 3), question card d23a248d-42ba-4b41-96bb-6de3727ee85e; stub details saved in the card (title "Confirm agents start on delivered messages", depends on parent).

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.
