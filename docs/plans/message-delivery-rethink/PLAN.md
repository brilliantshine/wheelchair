---
slug: message-delivery-rethink
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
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
| 15 | Split it off: the start check and retry for non-lead messages (Decisions 2, 8, 10, 14; Spec S2 and the screen rule at 5c2e59282) move to a follow-up thread, "Confirm agents start on delivered messages", depending on this one. IDEA "What good looks like" loses the re-send bullet, now under Not doing. This thread keeps the idle backstop, stuck-on-screen card and the lead unstarted-receipt card (split offer card d23a248d-42ba-4b41-96bb-6de3727ee85e) | S2 drew upheld blocking/major findings in rounds 1-3 while the rest settled; the backstop alone fixes the stall | idea-change |
| 16 | Split it off: recovery of a lead message a prompt ate (S1.5 unstarted-receipt card, dismissal and finalize; `unstarted_receipts`; the `not_taking_messages` card) moves to a follow-up thread, "Recover a lead message a prompt ate", depending on this one. A lead pinned by such a receipt stays as today (split offer card 43ccf928-1f5a-4ed0-b9d5-a4e98ef390ab) | That path drew upheld blocking/major findings in rounds 4-6 while the rest settled | idea-change |
| 17 | Claude Stop attribution uses positive transcript identity instead of the working indicator. Forward the Stop if the transcript cannot establish that it is from an older turn. Other adapters keep the screen check. | In live Claude Code 2.1.345 a valid Stop fired while its screen still showed working, and its raw prompt_id matched the human transcript turn. | lead (live build check) |
| 18 | A verdict carries the machine sample time and the hub compares it to the latest turn start. The quiet window still uses idle_since. | A key resets idle_since before the hub receives the submit reply. On an unchanged screen, every later verdict otherwise looks stale. | verification |

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

A Mermaid diagram of the flow belongs here, added by Stage 2 at approval — not while the
Spec is still churning. See `protocol/diagrams.md`.

### S0. Shape

The machine detects; the hub applies its reports via the event spool (`machine/service.js:2195`, FIFO `:3688-3700`). While a session stays quiet, the machine reports `idle`/`idle-blocked` every 5 minutes and the hub ends the turn through the real turn-end code (S1), or shows a stuck-on-screen (`prompt_stuck`) card when the agent cannot take input (S1.7). Delivery still goes only through `canDeliver` (`viewer/app/sessions.js:1133`); holds, Send now and `midTurn` unchanged; no ordinary message is typed mid-turn; the backstop itself never sends a key. Confirming that a non-lead started on a typed message, and retrying it, is not in this plan (split to its own thread, Decision 15).

```mermaid
flowchart TD
  A[Machine samples session every 10 s] --> B{Any activity in 5 min?<br/>log grew, screen changed,<br/>working indicator, key sent}
  B -- yes --> A
  B -- no --> C{Screen state}
  C -- empty composer, not working --> D[idle verdict, repeated every 5 min]
  C -- prompt, draft or unreadable --> E[idle-blocked verdict, repeated every 5 min]
  D --> F{Hub: stale or duplicate?}
  F -- yes --> X[Drop]
  F -- no --> G[Clear prompt_hold and its card]
  G --> H{Turn already ended or a hold set?}
  H -- yes --> X2[Wait for next verdict]
  H -- no --> I{Lead with unresolved receipt?}
  I -- yes --> X2
  I -- no --> J[Normal turn-end path:<br/>report, quiet, follow-through, deliver]
  E --> K{Queued messages and no open card?}
  K -- yes --> L[Post stuck-on-screen card, set prompt_hold]
  K -- no --> X3[Ignore]
```

New code: `machine/lib/activity.js` (tracker; called from `pollReadiness`, `machine/service.js:2419`) and `viewer/app/delivery-checks.js` (hub side and retry-tick work). `event()` routes `idle` and `idle-blocked` there early, like `internal_agent` (`viewer/app/sessions.js:2117`). Add both to `machine/AGENTS.md`, `viewer/AGENTS.md` and their tests to `test-support/test-map.json`.

**Reading the screen** (`observeTerminalState`): working means `run.active === true`; absent `run` is not working (`connectors/claude/machine.js:426`). `focus` is `composer`, `prompt`, `modal` or `unknown`; any other value, a missing one or a thrown call is `unknown` (`connectors/codex/managed-turn.js:535`, `connectors/kimi/machine.js:566,651`). **Empty composer**: `focus === 'composer' && composer.empty === true`. **Holding exactly T**: `focus === 'composer'` and `composer.draft_text` equals T after trimming trailing whitespace.

### S1. Idle backstop (Decisions 1, 3, 5, 7, 9, 11)

**S1.1 Sampling.** Every 10 s (`activitySampleMs`, injectable), `pollReadiness` samples each session that is `ready`, has no `end_reason` and is not `compacting`. The hub never samples.

**S1.2 Activity** is any of: (1) the CLI's log grew (`session.source_transcript`, else `adapter.findTranscript(session, session.account_dir)`, path cached, re-looked-up at most once a minute; Codex `connectors/codex/machine.js:571`, Claude `connectors/claude/machine.js:350`, Antigravity `connectors/agy/machine.js:338`, Kimi `connectors/kimi/machine.js:276`, Pi `connectors/pi/machine.js:174`); (2) the visible-pane hash (`machine/service.js:1090`) changed after digit runs become `#`; (3) the CLI is working; (4) a key actually reached the session. In memory; a machine restart costs at most 5 more minutes.

**S1.3 Periodic verdict.** At `now - last_activity_at >= 300000` (`idleBackstopMs`) and every 300000 ms after while the quiet stretch lasts, spool the current verdict with a fresh `delivery_id`:
- **ready** (no `observeTerminalState`, i.e. Pi; or empty composer and not working): `{type:'idle', session, thread_id, pane_generation, idle_since, sampled_at}`.
- **blocked** (any other screen): `{type:'idle-blocked', …, reason}`, reason `prompt`, `draft` or `unknown`. No keys (Decision 4). Both verdicts use the actual sample time as `sampled_at` (Decision 18). A ready verdict can also carry the current `context_tokens` reading from a runtime-compaction adapter.

On a stretch's first verdict set `turn_active = false` and `session.idle_backstop = { at, submitted_since:false }`; `turn_end_seq` untouched (`:3931-3933`).

**S1.4 Hub: applying `idle`.**
0. **Drop a stale verdict** (recording `delivery_id`): duplicate `delivery_id`, stale pane generation, session not live and ready, or `turn_started_at > sampled_at` (Decision 18). The hub can use `idle_since` for a verdict already spooled without `sampled_at`. A machine input can reset the quiet window before the hub records the submit as a turn start, so the hub compares the sample time rather than the start of quiet.
1. **Clear the stuck hold:** always delete `prompt_hold` if set, and resolve its card ("Cleared") only if that card is still open. This runs even when the turn has already ended.
2. **Ignore** (recording `delivery_id`): `turn_ended` already true, or any hold (`switching`, `recovery`, `restart_hold`, `compacting`, `permission_open`, `needs_open`, active `limited_until`, `succession.blocksDelivery`/closed gate, frozen handoff, `_archive_input_hold`; Decision 7; a turn end is also what clears `permission_open`, `viewer/app/sessions.js:2494-2499`). Nothing is stored; the next verdict retries.
3. **Enrolled leads:** if `hasUnresolvedEnrolledReceipt` or `hasUnsettledCompletionHold` (`viewer/app/lead-input.js:121,146`), do not end the turn; see S1.5.
4. **End:** `event(hub, { type:'turn-ended', session, thread_id, pane_generation, delivery_id, end_reason:'idle' }, …)` with no `turn_end_seq`, `turn_id` or `structured_stop`, so the sequence, turn-id, replay and deferral guards stay quiet (`viewer/app/sessions.js:2147-2198`); for a protected lead with `active_submit_id` add `submission:{id, state:'done'}` (`:2216-2229`).

Effects equal a real end: `endTurn`, `deliverReport` (`:905-935`), `quiet.arm`, `followThrough.boundary`, compaction check, `deliver`. The compaction check uses a reported count or keeps the last known count when the idle verdict has none. The hub sets `turn_end_reason = 'idle'` and `idle_ended_at`; every other turn end deletes `turn_end_reason`.

**S1.5 Enrolled leads.** Otherwise unchanged.
- **Accepted receipt, no completion:** a ready verdict is stable-idle evidence for the existing implicit completion (`this.hook(name, { type:'turn-ended', turn_id, source_id:'idle-backstop:<receipt id>', implicit:true, source_evidence }, { spooled:true, lockHeld:true, stableIdleTurnId: turn_id })`, locks as at `machine/service.js:2531-2595`, `:2441-2463`; `source_id` dedupes, `machine/lib/lead-input.js:1215-1222`).
- **Unstarted receipt** (pending, Enter attempted, no evidence; a prompt ate it): not handled here (Decision 16, split thread). The lead stays pinned by its receipt as today; S1.4 step 3 leaves its turn open.

**S1.6 Late real end.**
- **Hub, no new turn** (`turn_end_reason === 'idle'`, `turn_started_at <= idle_ended_at`): a later `turn-ended` runs through `event()` in late mode. Applied: `delivered_ids`, the usage reading including the `reading.limited_until` quota branch (`viewer/app/sessions.js:2294-2352`), `context_tokens`, provider ids, and `deliverReport`, a no-op once `target.finished` (`:906`), so it reports only if the idle end produced none. Skipped: `endTurn`, turn timestamps, `quiet.arm`, `followThrough.boundary`. A reported context count can also reach the existing compaction gate for this same turn, which prevents a second compaction. Delivery only for a report recipient; then delete `turn_end_reason`. `turn-failed` and `limit-hit` take the normal path.
- **Machine, new turn started:** a submit after an idle end sets `idle_backstop.submitted_since`. In `hook()` before `:3931`, a non-enrolled terminal `turn-ended` while that is set and the CLI is working belongs to the earlier turn: log it, do not count or forward it, clear `idle_backstop` (once per idle end). On Claude, use positive transcript attribution in place of the working indicator (Decision 17): only drop a Stop whose prompt identity is found in the bound transcript before a different newer human turn. With no positive attribution, forward it. Any other terminal hook clears `idle_backstop` and proceeds as today.

**S1.7 Stuck-on-screen card.** On `idle-blocked` for a session with queued entries and no open `prompt_stuck` card, post `addCard(thread, { kind:'needs', title:'An agent is stuck on its screen', reason:'prompt_stuck', body }, { system:true, session })` (pattern `viewer/app/quiet.js:31`) and set `target.prompt_hold = { card, reason }`, dequeuing nothing; with no queued work, ignore it. Body for `prompt`: "<name> has messages waiting, but its screen is showing a question, so nothing will be typed in. Open it from the Agents tab and answer it; messages resume within about 5 minutes once its screen is clear, unless something else is holding them." `draft`: "<name> has messages waiting, but it has unfinished text in its message box, so nothing will be typed in. Open it from the Agents tab and clear or send it; messages resume within about 5 minutes once its screen is clear, unless something else is holding them." `unknown`: "<name> has messages waiting, but its screen shows something the app cannot read, so nothing will be typed in. Open it from the Agents tab and check it; messages resume within about 5 minutes once its screen is clear, unless something else is holding them." For a lead with an unresolved enrolled receipt (`hasUnresolvedEnrolledReceipt`, `viewer/app/lead-input.js:121-126`), the body ends instead "…answer it. A message to it may not have gone through; if its messages don't resume, restart the lead." (Decision 16). Dismissing the card only closes it: `prompt_hold` stays until a valid `idle` clears it (S1.4 step 1), so nothing is typed onto a screen still showing a prompt or draft; if the screen is still blocked, the next verdict reposts the card, at most every 5 minutes. Send now still passes the hold (S1.8).

**S1.8 Holds.** `prompt_hold` joins `canDeliver`'s ordinary hold only when `!midTurn && !head.send_now_priority`; `sendNow`'s own check (`viewer/app/sessions.js:1986-1997`) does not gain it, so Send now passes it (Decision 13). Retry eligibility is unchanged (`needsQueueRetry`, `viewer/app/sessions.js:2857-2878`: a live target with queued entries is already a candidate after its restart-hold check); only S1.4 step 1 clears the hold.

### S3. Exactly once

The backstop types nothing: it only ends a turn the hub wrongly holds open, after which ordinary delivery runs exactly as today (queue ids, `submit_id`, `sent`, `delivered_ids` unchanged).

### S4. Interaction with existing paths

Enrolled lead input: only S1.5; take-back (`viewer/app/sessions.js:1915`) and Send now (`:1261`, `:1970`) untouched. Managed turns: S1 only. Keys route still marks a start on Enter (`viewer/app/routes.js:1553-1564`); the backstop ends a wrong one. quiet.js and follow-through: no code change. Results, messages and reports get the backstop; reviewer/verifier/researcher reports go through `deliverReport`; cross-thread messages land on a lead (S1). `canDeliver` gains only `prompt_hold`.

### S5. The idle designer (Decision 5) and the incident

- **Designer:** a Codex designer posts its result (`viewer/app/cards.js:720`), Stop hook missed; after 5 minutes the backstop ends the turn, `deliver` reopens it (`viewer/app/sessions.js:1819-1823`) and types the feedback. At done, tell Collin stub 27ee29b777e4 can be archived.
- **Incident:** the sub-lead's missed turn end is ended within about 5 minutes and its queue drains turn by turn. The 06:30 paste the model prompt ate: while the prompt shows, `idle-blocked` posts the stuck card and holds the queue; once answered, the next `idle` clears the card and delivery resumes. The eaten message itself is not recovered here (Decision 15, split thread).

### S6. Non-goals

No hook fixes or late-signal investigation (Decision 6); no auto-answering of prompts (Decision 4); no change to the card schema or agent wording; no mid-turn handover; no start check or retry for non-lead messages (Decision 15); no recovery of a lead message a prompt ate (Decision 16).

### S7. Docs

In `docs/guide/threads.md`, add a queue-section Q&A: a quiet agent gets its messages within about 5 minutes, and what the "stuck on its screen" card means and how to clear it. Also update the "may be stuck" line (`:22`). Add the Q&A to the `docs/guide/README.md` index (`CONTRIBUTING.md:43`). No protocol rule changes.

### Validation

Repo law: targeted commands only; whole suites are the full run's.

- `bash machine/test/run.sh machine/test/idle-backstop.test.js` (new): still Codex → `idle` at 5 min, again every 5 min, new `delivery_id`; working → nothing; ticking clock → `idle`; log growth delays; prompt/modal, draft, unknown → repeating `idle-blocked` with reason; Claude without `run` not working; late hook while working after a submit dropped once; enrolled accepted receipt → `idle-backstop:*` completion.
- `npm --prefix viewer test -- test/app-idle-backstop.test.js` (new): idle ends turn, delivers head; held verdict ignored, next applies incl. step 3; unresolved enrolled receipt not ended; reviewer report from transcript; quiet armed; follow-through boundary runs; late end: no second report/arm/delivery, reports if none, applies `limited_until`; duplicate `delivery_id` no-op; designer; incident with >100 queued entries delivers the head; `idle-blocked` then a message queues → one `prompt_stuck` card at the next verdict, hold, no dequeue, dismissing it keeps the hold and types nothing; a later valid `idle` on an ended turn clears card and hold; a stale-generation `idle` does not; Send now passes `prompt_hold`; a dismissed card keeps the hold until that idle; an unresolved lead receipt leaves the lead's turn open and posts no card besides `prompt_stuck`. Reproduce a key reset before the hub handles the submit reply, with no further pane or log activity. The fresh sample five minutes later applies both for an empty composer and for an unchanged prompt. A delayed verdict sampled before the newer turn still drops.

**Existing tests:**
- `bash machine/test/run.sh machine/test/codex-missed-turn-end.test.js machine/test/codex-stop-completion.test.js machine/test/agy-submit-recovery.test.js machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js machine/test/lead-send-now-evidence.test.js machine/test/kimi-turns.test.js machine/test/pi-guard.test.js machine/test/service.test.js`
- `bash machine/test/run.sh machine/test/name-guard.test.js`
- `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-hub.test.js test/app-restart-queue.test.js test/app-state-queue.test.js test/app-quiet.test.js test/app-follow-through.test.js test/char-hub-dispatch.test.js`
- `npm --prefix viewer run test:browser -- app-send-now.spec.js`
- `npm --prefix viewer test -- test/app-compaction.test.js` — idle with a fresh or known context count and a late Stop with new context evidence use the ordinary runtime compaction threshold and compact the same turn at most once.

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
| The first try starts in the sub-second gap between the machine's re-check and the retry paste, so the message arrives twice | Race inside a sub-second window (realism: rare path) (moved to the split thread, Decision 15) | planning |
| A late hook arrives after a fast following turn and ends a later turn early | Two unlikely events; costs one early delivery, never a lost message | planning |
| Pi has no working indicator or start evidence; a long silent Pi command could look idle | Pi is legacy and has no working indicator | planning |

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
| 4 | `leadInputEvidence` matches a non-lead's `[wc:from ...]`-prefixed multi-line message in Codex, Claude, Antigravity and Kimi logs (moved to the split thread, Decision 15) | planning |
| 5 | A new machine sending the two new event types (`idle`, `idle-blocked`) to an old hub does nothing harmful (older hub ignores them and only tries `deliver`) | planning |
| 6 | Each adapter's idle screen reads as an empty composer; otherwise that CLI gets the stuck card instead of its messages | review-round-1 |
| 7 | `draft_text` matches a multi-line `[wc:from ...]` paste in Codex, Antigravity and Kimi; otherwise the draft case alerts instead of pressing Enter (moved to the split thread, Decision 15) | review-round-1 |
| 8 | (moved to the split threads, Decisions 15 and 16) | review-round-1 |
| 9 | The collapsed-paste indicator shows within the settle time after a long paste in Claude, Kimi and Antigravity, so the first Enter is sent (moved to the split thread, Decision 15) | review-round-2 |
| 10 | An old machine answers 404 to `start-settled` and ignores `chain`; the hub drops the list without harm (moved to the split thread, Decision 15) | review-round-2 |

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
| intent | minor | Antigravity in-call re-press for a collapsed long paste unclear under the screen rule | upheld | moved with S2 to the split thread (Decision 15) |
| intent | minor | S1.7 "Cleared" can be skipped by S1.4's ignore list | upheld | S1.4 step 0 |
| intent | minor | Lost cross-reference: a turn end clears permission_open | upheld | S1.4 step 1 clause restored |
| mechanics | blocking | S2.4 null-boundary fallback runs before chain and screen checks; retry after pane replacement can resend a started message | upheld | moved with S2 to the split thread (Decision 15) |
| mechanics | blocking | 409 not_safe never reaches settleStart: machine client throws and drops fields (viewer/app/machine-client.js:79-81) | upheld | moved with S2 to the split thread (Decision 15) |
| mechanics | major | Attempt 2 exact draft: dismissal leaves turn_ended=false, final attempt never reaches Enter-only | upheld | moved with S2 to the split thread (Decision 15) |
| mechanics | major | started-from-reserved skips normal turn-start effects | upheld | moved with S2 to the split thread (Decision 15) |
| mechanics | major | Ledger entry copies and watch text exposed through session projections (viewer/app/sessions.js:314-320) | upheld | moved with S2 to the split thread (Decision 15) |

### Round 4 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `8d6e8dada`. **Outcome:** unclean (3 major upheld, all in the edited S1.4 step 0 / S1.7).

**Changed since Round 3:** start check split off (Decision 15; diff `git diff 5c2e59282 8d6e8dada -- docs/plans/message-delivery-rethink/`): S2, S3 and the screen rule removed; S0 rewritten; S1.4 step 0 (an `idle` clears an open stuck card before the ignore checks) and the restored `permission_open` clause; S1.5 names its cards; S1.7 now defines both cards itself (the `not_taking_messages` card is leads only); S1.8 holds and retry eligibility (from old S2.6, `prompt_hold` only); S3-S7 and Validation trimmed to match; IDEA "What good looks like" loses the re-send bullet (now Not doing); Check Once Built 4, 7, 9, 10 and Accepted Risk 1 marked moved.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Dismissing prompt_stuck releases the hold and can paste into a still-blocked screen | upheld | S1.7: dismissal keeps the hold; only a valid idle clears it |
| intent | minor | Step 0 auto-clears a lead receipt card, bringing back two cards | upheld | receipt-owned cards are never auto-cleared (S1.4 step 1, S1.5) |
| mechanics | minor | CoB 5 and Accepted Risk 3 still name removed start-check parts | upheld | reworded |
| mechanics | major | Dismissal releases hold before delivery; tick can paste into the prompt (viewer/app/sessions.js:3293-3296) | upheld | as intent row 1 |
| mechanics | major | Step 0 clears card before pane-generation/freshness checks; stale idle releases the queue | upheld | S1.4 step 0 drops stale verdicts first |
| mechanics | major | Receipt-owned card auto-resolve vs dismissal both set answered; resend before Collin dismisses | upheld | S1.5: only user dismissal authorizes finalize; S1.8 keys off it |

### Round 5 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `0f7efb742`. **Outcome:** unclean (1 blocking, 2 major upheld).

**Changed since Round 4:** diff `git diff 8d6e8dada 0f7efb742 -- docs/plans/message-delivery-rethink/PLAN.md`: S1.4 reordered (step 0 drops stale verdicts first; step 1 clears only a queue-held stuck card, even on an ended turn; steps renumbered 2-4); S1.5 receipt-owned cards, finalize only on user dismissal; S1.7 dismissal of a queue-held card keeps the hold until a valid `idle`, card wording; S1.8 retry eligibility keyed to a user-dismissed receipt card; Validation cases; Check Once Built 5 and Accepted Risk 3 wording.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Receipt-owned draft/unknown cards would say messages resume on their own, but only dismissal finalizes | upheld | S1.7: every receipt-owned card ends with the dismiss sentence |
| intent | minor | `answered_by` does not exist; dismissal writes `resolved_by` | upheld | S1.5 names `resolved_by === 'user'` |
| mechanics | blocking | Dismissed queue-held card: later idle no longer clears `prompt_hold` | upheld | S1.4 step 1 clears the hold whatever the card state |
| mechanics | blocking | `answered_by` vs `resolved_by` (dup of intent minor) | upheld | as above |
| mechanics | major | Old dismissal reused after a no-change finalize and a reposted card | upheld | S1.5 `finalize: pending|done`, one finalize per dismissal, uncertain retries on the same |

### Round 6 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `b9853fa86`. **Outcome:** unclean (2 major upheld, both in S1.5 unstarted lead receipts).

**Changed since Round 5:** diff `git diff 0f7efb742 b9853fa86 -- docs/plans/message-delivery-rethink/PLAN.md`: S1.4 step 1 clears `prompt_hold` whatever its card's state; S1.5 `resolved_by === 'user'`, one finalize per dismissal (`finalize: pending|done`), uncertain responses retry on the same dismissal; S1.7 receipt-owned cards always end with the dismiss sentence; S1.8 eligibility (pending finalize, or a `prompt_hold`); Validation cases.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S1.8 `prompt_hold` retry condition does nothing and can pin the thread in the retry bucket | upheld | S1.8 rewritten without it |
| intent | minor | S1.5 card field vs S6 "no change to the card schema" | upheld | moved with lead recovery to the split thread (Decision 16) |
| intent | minor | S1.4 step 1 wording self-contradicts | upheld | S1.4 step 1 reworded |
| mechanics | major | Uncertain finalize retry has no durable outcome keyed to the dismissal; lost no-change reply lets a later retry release the receipt | upheld | moved with lead recovery to the split thread (Decision 16) |
| mechanics | major | Ordinary receipt reconciliation can consume a lost `unsent` before S1.5 settles reservation, dismissal and stale turn together (viewer/app/sessions.js:3237,3272) | upheld | moved with lead recovery to the split thread (Decision 16) |

### Round 7 — 2026-12-10

**Lanes:** intent (claude preferred); mechanics (other family); cross-family: yes.

**Input:** `935f0c46a`. **Outcome:** clean (5 minor, all fixed).

**Changed since Round 6:** lead message recovery split off (Decision 16; diff `git diff b9853fa86 935f0c46a -- docs/plans/message-delivery-rethink/`): S1.3 drops `unstarted_receipts`; S1.4 step 1 reworded (always delete the hold, resolve the card only if open); S1.5 unstarted-receipt bullet replaced by "not handled here"; S1.7 now only the stuck-on-screen card with full bodies for all three reasons (no receipt-owned or `not_taking_messages` card); S1.8 holds only, retry eligibility unchanged; S3, S6, S7, Validation trimmed; IDEA Not doing gains the lead case; Check Once Built 8 marked moved.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Lead pinned by an eaten receipt gets a card promising messages resume | upheld | S1.7 lead body variant |
| intent | minor | S0 still says "delivery card" | upheld | reworded |
| intent | minor | Stray `;` in machine Validation line | upheld | fixed |
| mechanics | minor | Resume promise ignores other holds (usage limit, restart) | upheld | bodies qualified |
| mechanics | minor | S1.8 cites the wrong function | upheld | cites `needsQueueRetry` |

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
| T1 | tricky — Machine side of the idle backstop: activity tracker, periodic idle / idle-blocked verdicts, late-hook drop, enrolled stable-idle completion (S0, S1.1-S1.3, S1.5, S1.6 machine) | machine/lib/activity.js, machine/service.js, machine/test/idle-backstop.test.js, machine/AGENTS.md; connectors/*/machine.js leadInputCompletion paths only, plus Claude Stop attribution and its connector contract/router (Decision 17) | standard/high (claude-sonnet-5-5) | wc-dac98b9e3e0d-worker-4 (branch wc-dac98b9e3e0d-w1) | bash machine/test/run.sh machine/test/idle-backstop.test.js; existing machine tests in Validation | done |
| T2 | tricky — Hub side: apply idle / idle-blocked, late real end, stuck-on-screen card and prompt_hold (S1.4, S1.6 hub, S1.7, S1.8, S4) | viewer/app/delivery-checks.js, viewer/app/sessions.js, viewer/test/app-idle-backstop.test.js, viewer/AGENTS.md | standard/high (claude-sonnet-5-5) | wc-dac98b9e3e0d-worker-3 (branch wc-dac98b9e3e0d-w2) | npm --prefix viewer test -- test/app-idle-backstop.test.js; existing viewer tests and app-send-now.spec.js | done |
| T3 | Guide Q&A and index, test map entries (S7, S0 test-map); after T1 and T2 merge | docs/guide/threads.md, docs/guide/README.md, existing affected guide Source lines, test-support/test-map.json | light (claude-haiku-5-5) | wc-dac98b9e3e0d-worker-5 (branch wc-dac98b9e3e0d-w5) | node test-support/pick-tests.js checks; test-support tests | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

- 2026-12-10, after Round 3: S2 (start check and retry) drew upheld blocking/major findings in rounds 1, 2 and 3 and nothing else did in round 3. Split offer card d23a248d-42ba-4b41-96bb-6de3727ee85e answered "Split it off" (Decision 15). Outstanding stub handoff: post stub with review_approval d23a248d, details exactly: {"title": "Confirm agents start on delivered messages", "summary": "Split from plan message-delivery-rethink (docs/plans/message-delivery-rethink/PLAN.md on branch wc/dac98b9e3e0d). Build the start check for messages to non-lead agents: after the app types a message in, confirm from the agent's own log that it started on it; if not, retry once and only onto a clear input box, otherwise alert the user and the sender (Decisions 2, 8, 10 and 14; Spec S2 and the screen rule as they stood at the split). The open findings that drove the split are in that plan's Review Rounds table, rounds 1 to 3. Builds on the parent's idle backstop, so wait for it to merge.", "depends_on_parent": true}. Stub card a98ecfd5-a563-46a0-b753-f47cdcf1f1d3 posted; handoff complete.
- 2026-12-10, after Round 6: S1.5's unstarted-lead-receipt path (card, dismissal, finalize) drew upheld blocking/major findings in rounds 4, 5 and 6 and nothing else did in round 6. Split offer card 43ccf928-1f5a-4ed0-b9d5-a4e98ef390ab answered "Split it off" (Decision 16). Outstanding stub handoff: post stub with review_approval 43ccf928, details exactly: {"title": "Recover a lead message a prompt ate", "summary": "Split from plan message-delivery-rethink (docs/plans/message-delivery-rethink/PLAN.md on branch wc/dac98b9e3e0d). When a prompt eats a message typed into an enrolled lead, its receipt stays pending with Enter attempted and the lead's queue stays pinned. Build the recovery: the machine reports such receipts once the lead is quiet, the user gets a card, and dismissing it re-checks and, if the message never started, sends it once more without ever sending it twice. Start from Spec S1.5 (second bullet) as it stood at the split and the open findings in that plan's Review Rounds table, rounds 4 to 6. Builds on the parent's idle backstop, so wait for it to merge.", "depends_on_parent": true}. Stub card eab63b93-1c08-42f1-84c9-72d09100c966 posted; handoff complete.
- 2026-12-10 — Build started. Check Once Built owners: row 3 task-owned by T1; row 5 task-owned by T2; rows 1, 2 and 6 sub-lead-owned on the integrated build (need real CLI panes). Rows 4, 7-10 moved to split threads.
- 2026-12-10 — T1/T2 dispatch blocked: every `session start` returned 503 hub unavailable for ~45 min (viewer at ~93% CPU, across a 13:47 restart). Asked the lead; retries reuse attempts mdr-T1-1 / mdr-T2-1.

- 2026-12-10 — Replacement build reconciliation at 1593c4ac1: the task table has T1–T3 pending, no committed worker reports or acceptance entries, and no live workers. Resume the existing task IDs with the two split scopes excluded. T1 and T2 will be reviewed as tricky because they coordinate turn lifecycle and input state.

- 2026-12-10 — Replacement dispatch blocked. Initial session list succeeded and showed no workers. Both T1 and T2 starts and their retries returned `wc: hub unavailable` using attempts `mdr-T1-1` and `mdr-T2-1`. A subsequent session list also failed. Viewer health answered HTTP 200, but no worker branch or worktree appeared. No implementation or verification ran. On recovery, reconcile session list before retrying the same attempts. T3 remains pending behind T1 and T2.

- 2026-12-10 — At the lead's request, retried each worker start once with fresh attempt IDs. `mdr-T1-2` exited 1 with `wc: hub unavailable` after 1m31.610s. `mdr-T2-2` exited 1 with the same stderr after 1m31.609s. The session list for this round succeeded and showed no workers. No worker branch or worktree appeared during either start.

- 2026-12-10 — Replacement sub-lead (sub-lead-6) ran exactly one timed T1 start as the lead asked: `wc.js session start --role worker --tier standard --brief-file /tmp/wc-dac98b9e3e0d-mdr-6/T1.md --attempt mdr-T1-4`, from 18:09:20 to 18:10:54 PST. It exited 1 with stdout empty and stderr `wc: hub unavailable` (real 1m33.644s, user 0m0.058s, sys 0m0.004s). Not retried; T2 was not started. Waiting on the lead's hub trace.

- 2026-12-10 — Replacement sub-lead (sub-lead-7): posted a build progress card with the full tasks list, then started workers with `--task`. T1 `--task T1 --attempt mdr-T1-5` started in 31.6 s (18:17:29-18:18:00) as wc-dac98b9e3e0d-worker on gpt-6.1-terra, branch wc-dac98b9e3e0d-w1. T2 `--task T2 --attempt mdr-T2-5` started in 15.6 s as wc-dac98b9e3e0d-worker-2 on gpt-6.1-terra, branch wc-dac98b9e3e0d-w2. Briefs reused from sub-lead-6 (/tmp/wc-dac98b9e3e0d-mdr-7/). T1 and T2 own disjoint paths and run in parallel; T3 waits for both.

- 2026-12-10 — Queued messages were not reaching idle sessions (this plan's bug class), so worker reports never reached me; the lead typed status into my pane (Collin authorised working around the app). T1 paused because the Codex and Kimi `leadInputCompletion` reject the S1.5 stable-idle implicit completion, so Check Once Built row 3 cannot pass inside its file list. Lead decision: T1's ownership widens to `connectors/*/machine.js`, `leadInputCompletion` paths only, so every adapter accepts it. T2 failed its gate twice: (1) the brief's viewer commands lacked the `test/` prefix the viewer runner needs (`npm --prefix viewer test -- test/app-idle-backstop.test.js`), a brief defect; (2) its new fixture got HTTP 403 in setup. At the lead's request both workers were told to carry on (T2 with corrected paths and the 403 to fix against viewer/test/helpers) rather than restarted.

- 2026-12-11 — Sub-lead-8 reconciled the replacement build. Neither draft landed or has acceptance evidence. T1 stopped on the late-hook fixture at 94bbe4c83; T2 stopped on recipient-submit observation at 261ff3e53. The existing sessions are idle. Replace both on their prior branches under the same task IDs at Standard/high (previously Standard/medium), with briefs naming the fixture paths to check. T3 remains pending behind both.

- 2026-12-11 — Replacement attempts mdr-T1-6 and mdr-T2-6 started as worker-4 and worker-3, respectively, on their existing branches. The Worker ladder selected Claude Sonnet 5.5 for both.

- 2026-12-11 — Live Check Once Built row 2: a real Claude Code 2.1.345 Stop capture showed an empty composer with working=true; after the hook returned it was working=false. The Stop prompt_id matched the human transcript promptId and turnPromptId. Lead decided to replace the Claude-only pane check with positive older-turn transcript attribution, forwarding inconclusive Stops. T1 covers the correction.

- 2026-12-11 — T3 also owns mechanical line-number remaps for guide Source citations affected by T1/T2, as required by CONTRIBUTING.md. Use a diff line map from the comparison commit and verify any citation whose original lines changed.

- 2026-12-11 — T1 accepted (band: self): merged e3f255110 after the 18 backstop cases, 322 machine regressions and the name/contract/Codex Stop evidence checks passed independently. Check Once Built row 3 covered by all four real adapters and service routing. The comparison checkpoint enrolled the report with no visual evidence. The worker reposted its result with the full revision after the comparison route rejected a short SHA.
- 2026-12-11 — Choice: T1, sampling order: the short idle-finished path runs first in a poll and the periodic verdict remains due at five minutes.
- 2026-12-11 — Choice: T1, activity tracker: transcript replacement counts as activity and the due check precedes pane capture.
- 2026-12-11 — Choice: T1, machine input: successful pane send-keys and paste-buffer reset activity through the shared tmux wrapper. Enter and C-m mark a submit after the idle verdict.
- 2026-12-11 — Choice: T1, late hooks: managed turns keep their existing attribution and are exempt from the pre-sequence late-hook drop.
- 2026-12-11 — Choice: T1, Claude Stop attribution: stopIsFromEarlierTurn requires a distinct newer human prompt identity and excludes same-run steering rows.
- 2026-12-11 — Choice: T1, connector completion: stable idle completion requires a matching accepted, incomplete receipt.
- 2026-12-11 — Choice: T1, machine fixtures: controlled Date.now and fake tmux exercise sampling and input without wall-clock waits.

- 2026-12-11 — T2 accepted (band: self): merged 16a89d41d after the 13 idle-backstop checks, 334 viewer regressions and 12 Chromium Send now checks passed independently. Check Once Built row 5 covered by the base hub compatibility run and the unknown-event fallback in source. The comparison checkpoint enrolled the report with no visual evidence.
- 2026-12-11 — Choice: T2, designer feedback: restored the base legacy starter-message fallback for older queue entries without an explicit reopen marker.
- 2026-12-11 — Choice: T2, late hook markers: clear the idle reason on any current applied end, including turn-failed and limit-hit, while stale events leave it alone.
- 2026-12-11 — Choice: T2, gate test: export canDeliver for direct coverage of the hold and bypasses.
- 2026-12-11 — Choice: T2, stuck card wording: unexpected blocked reasons use the approved unknown wording.
- 2026-12-11 — Choice: T2, hold release fixture: exercise immediate submit with an open turn and cover clear-only on an already-ended turn separately. Retry handles the latter.
- 2026-12-11 — Choice: T2, compatibility evidence: run an old hub archive in scratch and keep its command output in the task report.

- 2026-12-11 — T3 started as worker-5 after both implementation branches merged. Attempt mdr-T3-1, Claude Haiku 5.5 on Light.

- 2026-12-11 — T3 accepted (band: scout): merged 77bda4126 after the integrated picker, 115 test-support checks, and whitespace check passed independently. The report-only final commit changed no tested files. The scout verified the guide index, Source remaps and test mappings. The comparison checkpoint enrolled the report with no visual evidence.
- 2026-12-11 — Choice: T3, guide structure: one Q&A covers timing and the stuck-screen card, with an index entry. The existing stuck paragraph names the reason for idle helpers.
- 2026-12-11 — Choice: T3, guide override: explains that Send now can bypass the stuck-screen hold.
- 2026-12-11 — Choice: T3, picker: add each test as a self-entry using the existing app-packages pattern.
- 2026-12-11 — The worker used a scratch script to remap guide Source lines and used a scratch clone to exercise individual picker rules. The sub-lead clarified the examples of other holds and narrowed the Send now wording after the scout review.
- 2026-12-11 — Integrated Check Once Built rows 1, 2, 3, 5 and 6 passed. The second Claude composer probe matched the managed launch setting after the standalone probe exposed a ghost suggestion. See COMPLETION.md.

- 2026-12-11 — Verification attempt 1 uncovered the stale-verdict ordering defect. The real tracker emitted idle and idle-blocked at +300100 and +600100 ms for input at +100 ms and a hub start at +300 ms. The current hub dropped all four. The lead approved Decision 18 after reproduction. No full run started on this revision.

- 2026-12-11 — Verification attempt 1 at 405c1db09: Claude Opus 5.5 passed and noted the possible stale timestamp issue. The sub-lead reproduced it. GPT-6.2 Sol found that the real Antigravity hook dropped the implicit completion before reaching the receipt handler, leaving an accepted lead receipt active. Both are required fixes.
- 2026-12-11 — The sub-lead applied remediation 1 directly with the lead’s approval. The hub requires a task on the pinned build progress card for comparison-mode worker starts, and verify progress replaces that card. Preserved the verifying status and checkpointed both first-round reports with no visual evidence.
- 2026-12-11 — Decision 18 now uses sampled_at for freshness with idle_since as fallback on old verdicts. A real app submit fixture recorded the key before the reply, then proved a later empty sample unblocked delivery and a later blocked sample posted the card. A stale sample could not clear its hold.
- 2026-12-11 — Antigravity now gets the bound conversation ID on the implicit Stop event. Reproduced the failed receipt on the real hook, then confirmed completion and no second completion on repeated idle. All four enrolled adapters produced turn-ended and idle in the independent probe after the repair.

- 2026-12-11 — Verification attempt 2 at 9abaf6903 confirmed both repairs and found a separate Kimi readiness fixture failure. Both verifiers reproduced the uninitialized tracker in a test that skipped the constructor. The sub-lead applied the small fixture repair directly under the standing approval. The original permission assertions are retained, and the isolated Kimi file passed all 40 tests. Checkpointed both reports without visual evidence.

- 2026-12-11 — Verification attempt 3 at f4cb54613 confirmed the Kimi fixture and both earlier fixes. Claude passed. GPT reproduced the S1.4/S4 runtime compaction regression: idle and a late Antigravity Stop issued zero requests where a real Stop alone issued one. Under the standing authorization, the sub-lead passed the available adapter context count through idle, preserved known counts when none was reported and used the existing same-turn compaction guard on a late count. The reproduction now makes one request in both paths. The focused checks passed (20 machine, 27 hub and compaction). Both verifier reports were checkpointed without visual evidence.

- 2026-12-11 — Both verification attempt 4 lanes passed 7f4d98f55. All nine full-run suites passed on the same revision after an initial Chromium screenshot timeout. Both the checked and comparison revisions passed isolated repetitions of that test. The successful full rerun supplies coverage and is pasted in COMPLETION.md. No new rare paths were accepted.

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.
