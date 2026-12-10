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

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

A Mermaid diagram of the flow belongs here, added by Stage 2 at approval — not while the
Spec is still churning. See `protocol/diagrams.md`.

### S0. Shape

Both halves run on the machine service, which sees the pane and the CLI's log; the hub applies what it reports via the event spool (`machine/service.js:2195`, FIFO `:3688-3700`). S1: after 5 minutes with no activity the machine reports `idle` and the hub ends the turn through the real turn-end code. S2: after an ordinary submit the machine looks for start evidence and reports `submit-started` / `submit-unstarted`; the hub retries once, then alerts. Delivery still goes only through `canDeliver` (`viewer/app/sessions.js:1133`); holds, Send now and `midTurn` are unchanged; ordinary messages are never typed mid-turn.

New code goes in `machine/lib/activity.js` (tracker and start watches, called from `pollReadiness`, `machine/service.js:2419`) and `viewer/app/delivery-checks.js` (hub handling). `event()` sends the four new event types to `delivery-checks.js` early, the way it already does for `internal_agent` (`viewer/app/sessions.js:2117`). Add both files to `machine/AGENTS.md` and `viewer/AGENTS.md`, and add their tests to `test-support/test-map.json`.

### S1. Idle backstop (Decisions 1, 3, 5, 7)

**S1.1 Where it runs.** Every 10 s (`activitySampleMs`, injectable for tests), `pollReadiness` samples every session with `status === 'ready'` that has no `end_reason` and is not `compacting`. Nothing on the hub polls.

**S1.2 What counts as activity.** A sample counts as activity when any of these holds:
1. **The CLI's log grew.** The size of the session's transcript or rollout changed: `session.source_transcript`, or else `adapter.findTranscript(session, session.account_dir)`, with the found path cached and looked up again at most once a minute. (Codex `connectors/codex/machine.js:571`, Claude `connectors/claude/machine.js:350`, Antigravity `connectors/agy/machine.js:338`, Kimi `connectors/kimi/machine.js:276`, Pi `connectors/pi/machine.js:174`).
2. **The screen changed.** A hash of the visible pane (`this.pane(name)`, `machine/service.js:1090`, no history) changed after every run of digits is replaced by `#`. Masking digits keeps a ticking clock or counter from making an idle CLI look busy. A spinner glyph changing still counts.
3. **The CLI shows it is working.** The adapter has `observeTerminalState` and it returns `run.active === true`. (Claude `connectors/claude/machine.js:407-426`, Codex `connectors/codex/managed-turn.js:497` with `isCodexWorking` `:17-21`, Antigravity `connectors/agy/machine.js:494`, Kimi `connectors/kimi/machine.js:553`). So a working CLI's timer or spinner is activity on every sample, even in a long silent tool run.
4. **A submit or key press reached the session.** That is a submit through any path, including enrolled lead input (`machine/lib/lead-input.js:744`) or a keys request. Each path already clears `idleSince` (`machine/service.js:3036`), and the same spot resets the tracker.

The tracker is in memory; a machine restart costs at most another 5 minutes.

**S1.3 The verdict.** When `now - last_activity_at >= 300000` (`idleBackstopMs`, injectable), the machine decides once for that quiet stretch:
- **ready:** either the adapter has no `observeTerminalState` (Pi), or `focus === 'composer'`, the composer is empty (`composer.empty !== false`) and `run.active` is false. The machine spools `{type:'idle', session, thread_id, pane_generation, idle_since}`.
- **blocked:** `focus` is `prompt` or `modal`, or the composer holds text. The machine spools `{type:'idle-blocked', session, thread_id, pane_generation, reason:'prompt'|'draft', idle_since}`. It never presses keys (Decision 4).

The machine emits at most one of these per quiet stretch. The next activity re-arms it. It emits whatever the machine believes about `turn_active`, so a turn the hub alone thinks is running is covered too. Locally the machine then sets `turn_active = false` and records `session.idle_backstop = { at, submitted_since: false }`. It does not change `turn_end_seq`, which keeps counting real hook ends (`machine/service.js:3931-3933`).

**S1.4 Hub: applying `idle`.** In `delivery-checks.js`:
1. Ignore the event (but record its `delivery_id`) when any of these holds: the `delivery_id` is a duplicate; the pane generation is stale; the session is not `live` and `ready`; `turn_ended` is already true; `turn_started_at > idle_since`; or any of `switching`, `recovery`, `restart_hold`, `compacting`, `permission_open`, `needs_open`, an active `limited_until`, `succession.blocksDelivery` / gate closed, a frozen handoff or `_archive_input_hold` is set. Those flows own the turn state (Decision 7). Permission and needs are on this list because a turn end clears `permission_open` (`viewer/app/sessions.js:2494-2499`).
2. Enrolled leads: if `leadInput.hasUnresolvedEnrolledReceipt` or `hasUnsettledCompletionHold` is true (`viewer/app/lead-input.js:121,146`), the hub does nothing. The machine handles that case in S1.5.
3. Otherwise call `event(hub, { type:'turn-ended', session, thread_id, pane_generation, delivery_id, end_reason:'idle' }, …)`, carrying no `turn_end_seq`, no `turn_id` and no `structured_stop`. With those fields absent, the stale-sequence, `last_turn_id`, restart-replay and deferral guards do not fire (`viewer/app/sessions.js:2147-2198`). For a protected lead with `active_submit_id`, add `submission:{id: active_submit_id, state:'done'}` so the existing terminal-submission match settles it (`:2216-2229`).

A real end and an idle end therefore have the same effects: `endTurn`, `turn_ended = true`, `deliverReport` (which reads the transcript when there is no hook text, `:905-935`), `quiet.arm` (`:2465`), `followThrough.boundary` (`:2558`), the compaction check, then `deliver`. This is how quiet and follow-through "treat it the same" (Decision 7).

The hub also sets `target.turn_end_reason = 'idle'` and `target.idle_ended_at`, and every other path that ends a turn deletes `turn_end_reason`.

**S1.5 Enrolled leads.** Enrolled dispatch, receipts, take-back and Send now are not changed. For an enrolled session with an accepted receipt that has no completion, a `ready` verdict is passed as stable-idle evidence into the existing implicit-completion path. The call is `this.hook(name, { type:'turn-ended', turn_id, source_id:'idle-backstop:<receipt id>', implicit:true, source_evidence: await buildImplicitSourceEvidence(...) }, { spooled:true, lockHeld:true, stableIdleTurnId: turn_id })`, under `withSessionLock` and `withHookLock`, the same pattern as `reconcileEnrolledInterrupt` (`machine/service.js:2531-2595`) and the Claude/Antigravity idle path (`:2441-2463`). The `source_id` keeps replays to one (`machine/lib/lead-input.js:1215-1222`). Whether each adapter's `leadInputCompletion` accepts it is a Check Once Built row.

**S1.6 Late real turn end after an idle end.**
- **On the hub, when no new turn has started:** `turn_end_reason === 'idle'` and `turn_started_at <= idle_ended_at`. A later `turn-ended` for the session is taken as the late end of that same turn. Record its `delivery_id`, usage reading, `context_tokens` and provider ids, delete `turn_end_reason`, and return `{ok:true, late:true}`. Skip `endTurn`, `deliverReport`, `quiet.arm`, follow-through and delivery. `turn-failed` and `limit-hit` still go through the normal path, because the holds they set matter.
- **On the machine, when a new turn has started:** a submit after the idle end sets `idle_backstop.submitted_since = true`. In `hook()` for a non-enrolled terminal `turn-ended` (before `machine/service.js:3931`): if `idle_backstop.submitted_since` is set and `observeTerminalState(pane).run.active` is true, the end must belong to the earlier turn. Log it, do not increment `turn_end_seq`, do not forward it, and clear `idle_backstop`. This happens at most once per idle end. Any other terminal hook clears `idle_backstop` and is processed as today.

**S1.7 `idle-blocked` on the hub.** If the session has queued entries or a start check (S2), the hub posts the alert from S2.5 with the reason `prompt` or `draft`, once per stretch (deduplicated by the open card). Otherwise it ignores the event.

### S2. Start check (Decision 2)

**S2.1 Scope.** The start check covers entries dispatched by ordinary `deliver` through `/v1/sessions/:name/submit` (`viewer/app/sessions.js:1719-1723`) to a session whose role is not `lead`. That is every non-lead role on every CLI, and it includes the incident sub-lead and the designer. These are excluded because they already have their own start evidence and retries:
- `midTurn` / Send now
- `restart_context` entries
- `consultation`
- `_lead_input` entries (enrolled or legacy pin)
- managed-turn submits (Codex leads, `:329`, with protected-submit outcomes at `machine/service.js:2921-2946`)

Leads keep their existing guarantees and code paths.

**S2.2 Request.** For an entry in scope the hub adds `start_check: true` to the submit payload. A machine that supports it answers `{…, start_check: 'watching'}`. With no such answer (an older machine, or an adapter that cannot check), the hub keeps today's behaviour, and the backstop still applies.

**S2.3 The machine's start watch.** Just before the paste, in `submit` (`machine/service.js:2858`, body from `:2900`), the machine captures `boundary = await adapter.leadInputBoundary(session, pane, {})`. That method exists for Codex `:596`, Claude `:482`, Antigravity `:515` and Kimi `:657`. If it returns `null` (Pi, or a transcript not yet bound), the machine answers without `start_check` and no watch is made: an explicit "unavailable", not an implied success.

When `finishAccepted` runs (`:3001`), the machine persists `session.start_watches[submit_id] = { text, boundary, pasted_at, pane_generation, attempt, retry_of, reported:null }` with `persistSessions`. The watch survives a machine restart.

Each `pollReadiness` checks every watch with `adapter.leadInputEvidence(session, { id: submit_id, text, boundary }, pane)` (Codex `connectors/codex/machine.js:612-733`, Claude `:514`, Antigravity `:529`, Kimi `connectors/kimi/machine.js:673`). These are the matchers enrolled leads already use, and they look for the exact text after the boundary:
- **Started:** `disposition` is `accepted` or `queued`. For Codex that means a matching user message tied to a `task_started` / `turn_context` turn. The machine spools `{type:'submit-started', submit_id, turn_id}` and drops the watch.
- **Not started:** the watch has passed 60 s (`startCheckMs`, injectable) of time in which `run.active` was false, with no match. Time while the CLI shows working does not count, so text the CLI queued behind real work is never retried. The machine spools `{type:'submit-unstarted', submit_id, reason}` once (`reason`: `prompt` if focus is a prompt or modal, `draft` if the composer still holds the text, else `no_evidence`) and sets `reported:'unstarted'`. It keeps watching without saying anything, so a late start still sends `submit-started`.
- The machine drops a watch 30 minutes after the paste, or when `pane_generation` changes, without reporting.

Incident: only `thread_settings_applied` after the Enter matches nothing, so after 60 s idle it is `submit-unstarted` (`no_evidence`, or `prompt`). Log growth alone never proves a start.

**S2.4 The hub ledger and the one retry.** When `deliver` accepts an in-scope submit that answered `watching`, the same `hub.save` that removes the head and appends `sent` (`viewer/app/sessions.js:1808, 1893-1909`) also stores `target.start_checks[submit_id] = { entry: <the dispatched entry, deep copy>, attempt, at }`.
- **`submit-started`:** delete the ledger record for that id, and also its `retry_of` record when it has one.
- **`submit-unstarted` on attempt 1:**
  - Set `turn_ended = true` and `turn_end_reason = 'not_started'`, without the turn-end effects (no turn ran: no `endTurn` report, no quiet, no follow-through).
  - Put the stored entry back at the queue head, after any unresolved pinned entries, using the same insertion rule as `enqueue(…, first=true)` (`:1065-1083`). Delete its `submit_id` and set `start_retry = { of: <id>, attempt: 2 }`.
  - Keep the ledger record as `{state:'retrying'}`, and save.
  - `deliver` then gives it a new submit id, which must be new because the machine's id cache would otherwise answer `duplicate` without pasting (`machine/service.js:2946`), and sends `retry_of: <first id>`.
  - On the second attempt, do not append a second `sent` record, a second `peer-log` line or a second designer reopen (`:1817-1823`).
- **Retry on the machine:**
  - Before pasting, the machine runs evidence once more for the `retry_of` watch. If that shows the first try started, it answers `{ok:true, already_started:true}` without typing anything, and the hub settles it like `submit-started`.
  - If the composer holds exactly this text (the `draft` case), the machine presses Enter only. This reuses the `pendingPastes` / `enter()` logic (`machine/service.js:2976-3000, 3048-3051`) and adds no second paste.
  - If the composer holds other text, the machine refuses with 409 `composer holds other text`. The hub treats that as the second try failing.
- **`submit-unstarted` on attempt 2, or the second try refused:** go to the alert (S2.5). The entry is not requeued.

Every handler checks that the `submit_id` has a ledger record in the expected state. Unknown or already-settled ids are ignored, which together with `delivered_ids` (`viewer/app/sessions.js:2101`) makes replays harmless. Ledger records older than 35 minutes, or from an older pane generation when a new `ready` arrives, are dropped on the retry tick (`viewer/app/sessions.js:3260`).

**S2.5 The alert.** The hub (the app, not the lead) does three things:
1. It posts a system needs card: `addCard(thread, { kind:'needs', title:'An agent is not picking up messages', reason:'not_taking_messages', body:'<name> was sent a message twice but did not start on it. Its screen may be showing a prompt. Open it from the Agents tab; dismiss this card to send the message once more.' }, { system:true, session: target.name })`. (pattern: `viewer/app/quiet.js:31`, `viewer/app/sessions.js:2385`).
2. It sends the sender a message with `enqueue(hub, thread, sender, '[wc:from app] your message to <name> was typed in twice but <name> did not start on it; the user has been told. It will be sent again once they clear the problem.', 'app')`. The sender comes from a new `from` field that `cards.js` sets on `message` and `result` queue entries (`viewer/app/cards.js:706-712, 726`), falling back to the leading `[wc:from <name>]` marker. User/app/card entries get only the card.
3. It stores `{ state:'failed', card }` on the ledger record.

While that card is unanswered, `canDeliver` and `held` treat the session as held (`start_hold`). Once it is answered (dismiss, `viewer/app/threads.js:1241-1248`), the retry tick requeues the entry at the head as a fresh attempt 1 and deletes the record. A late `submit-started` for the failed id resolves the card (`resolveCard(card,'app','Picked up')`) and deletes the record without requeueing.

### S3. Exactly once

The backstop types nothing; entries leave the queue only on machine acceptance (`viewer/app/sessions.js:1808`). A message is retyped only after `submit-unstarted`, once, after a machine re-check. Ledger, queue and `sent` save together; events wait in the spool until acknowledged; watches persist across a machine restart; replays are stopped by `delivery_id` dedup plus ledger-state checks.

### S4. Interaction with existing paths

- **Enrolled lead input:** unchanged apart from S1.5; take-back (`viewer/app/sessions.js:1915`) and Send now (`:1261`, `:1583`) untouched. **Managed turns:** outside S2; backstop via S1.4 step 3.
- **The keys route** still marks a turn started on Enter (`viewer/app/routes.js:1553-1564`). If that start is wrong, the backstop ends it after 5 minutes, and the key press itself counts as activity.
- **quiet.js, follow-through:** no code change; they see `turn_ended` via the shared end path. **Results** (`source:'result'`) are ordinary entries and get both halves; reviewer/verifier/researcher reports come via `deliverReport`. **Cross-thread messages** land on a lead: backstop only.
- **Holds** (Decision 7): S1.4 step 1, and `canDeliver` is unchanged apart from adding `start_hold`.

### S5. The idle designer (Decision 5) and the incident

- **Designer:** a Codex designer posts its result (`finished = true`, `viewer/app/cards.js:720`) and its Stop hook is missed. The lead's feedback queues. Five minutes later the backstop ends the turn, `deliver` reopens the designer (`viewer/app/sessions.js:1819-1823`) and types the feedback in. If Codex does not start on it, S2 retries and then alerts. At done, tell Collin that stub 27ee29b777e4 can be archived.
- **Incident:** the 06:30 paste eaten by the model prompt is reported unstarted at about 06:31 and retried once (Enter only if the text is still in the composer); a second failure gives the card, the sender message and a held queue. A plain missed hook is ended by the backstop within about 5 minutes and the queue then drains turn by turn.

### S6. Non-goals

- No hook fixes and no investigation of the late signal (Decision 6).
- No auto-answering CLI prompts (Decision 4, stub 85b10ddf4e08).
- No change to card schemas or to what agents say to each other.
- No mid-turn handover of ordinary messages.
- No start check for Pi or before a transcript is bound.

### S7. Docs

`docs/guide/threads.md`: a Q&A in the queue section (an agent gone quiet gets its messages within about 5 minutes; what the "not picking up messages" card means and how to clear it) and the "may be stuck" line (`:22`). No protocol rule change.

### Validation

Repo law: CONTRIBUTING.md validation for machine/ and viewer/ is covered by the targeted commands below; whole suites are the full run's.

- **S1** (tracker, verdicts, emission, late end on the machine): `bash machine/test/run.sh machine/test/idle-backstop.test.js` (new). Required cases: (1) A Codex fake that stays still for longer than an injected threshold emits one `idle`. (2) A Codex pane showing "Working (… esc to interrupt)" for longer than the threshold emits nothing. (3) A pane with a ticking clock and nothing else changing still emits `idle`. (4) Log growth delays the verdict. (5) A prompt or modal on screen emits `idle-blocked` with reason `prompt`; a draft in the composer emits reason `draft`. (6) Only one event per quiet stretch. (7) A late real hook while working after a submit is dropped once; the next one is forwarded. (8) An enrolled Claude receipt gets an implicit completion with `source_id` `idle-backstop:*`.
- **S1 on the hub:** `npm --prefix viewer test -- app-idle-backstop.test.js` (new). Cases: (1) An idle event ends the turn and delivers the queue head. (2) It is ignored under each hold in S1.4 step 1. (3) It is ignored for an unresolved enrolled receipt. (4) A reviewer's report is delivered from the transcript. (5) A quiet worker is armed and later reminded. (6) A lead's follow-through boundary runs. (7) A late real `turn-ended` causes no second report, quiet arm or delivery. (8) A duplicate `delivery_id` changes nothing. (9) The designer case. (10) The incident case with more than 100 queued entries delivering the head.
- **S2 on the machine:** `bash machine/test/run.sh machine/test/submit-start-check.test.js` (new). Cases: (1) A Codex rollout gaining only `thread_settings_applied` gives `unstarted/no_evidence`. (2) A Codex rollout with a user message and `task_started` gives `started`. (3) Claude, Antigravity and Kimi transcript fakes each start. (4) Working time does not count toward 60 s. (5) A watch survives a service restart. (6) A `retry_of` whose first try has started answers `already_started` with no paste. (7) The draft case presses Enter only. (8) Other text in the composer gives 409. (9) A null boundary (Pi) answers without `start_check`.
- **S2 and S3 on the hub:** `npm --prefix viewer test -- app-start-check.test.js` (new). Cases: (1) The ledger is saved with the dequeue. (2) Attempt 1 unstarted requeues with a new submit id and appends no second `sent`. (3) Attempt 2 unstarted posts one `not_taking_messages` card and one sender message, and holds the queue. (4) Dismissing the card requeues once. (5) A late `submit-started` resolves the card without a resend. (6) Replayed events and a hub restart between the ledger write and the event produce no duplicate. (7) Lead, Send now, restart-context and consultation entries carry no `start_check`. (8) An old machine with no `watching` behaves as today.
- **Existing tests, all items:**
  - `bash machine/test/run.sh machine/test/codex-missed-turn-end.test.js machine/test/codex-stop-completion.test.js machine/test/agy-submit-recovery.test.js machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/kimi-turns.test.js machine/test/pi-guard.test.js machine/test/service.test.js`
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

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.
