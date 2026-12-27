---
slug: prompt-helper-reports
status: verifying
created: 2026-12-26
---

# A finished helper's report arrives promptly

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | An accepted mid-turn input triggers a reminder that calls it a user message (`machine/lib/native/reply-due.js:3-4,43`) | A report must not make an agent write a visible reply | no | Spec 5 |
| W2 | Delivering a result to a lead mid-turn makes the turn private and marks its open requests shared (`viewer/app/follow-through.js:153-174`) | A reply Collin is waiting for must stay visible | no | Spec 3: no lead turn is joined (D11) |
| W3 | Input during an agent's first turn is excluded (`hold.initial_role`) | Whether a sub-lead does its build in that turn, which would leave the main case unfixed | no | Confirmed: the first turn is normally the whole build. Spec 3 |
| W4 | A helper that fails or dies sends an app notice, not a result | A starter waiting mid-turn needs these too | no | Spec 2 |
| W5 | The Kimi and Antigravity mid-turn call is known from published documents only; Kimi is not installed here, and Google does not name the call | What we can rely on, and what happens when it is missing | no | Not used in this round (D10). Corrected by D12: Kimi 2.11.0 is installed and advertises it; Antigravity 1.6.4 does not |
| W6 | An open tool call delays when the AI sees new input; a command wait lasts up to 60 seconds | Whether an arriving report should end that wait early | no | Spec 6 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Three rounds, one pull request each: prompt reports, closing the gaps, the switch (card c7866503-6c40-af8b-7fbd-f26eb233495e) | Each part is tested before the next relies on it | user |
| D2 | Plan depth is thorough (card 33230cf4-022b-9a20-56b9-5e91edcdccee) | Rounds 2 and 3 put every project on this | user |
| D3 | Overlap with fe85c7628f70: keep the plan as it is. The shared work is message delivery in `viewer/app/sessions.js`, which that thread may move; it had no approved plan at the time. New code goes where it fits best (overlap card fc34116b-957b-576b-f9c7-2f2c2323e926) | Collin chose this over a separate small file | user |
| D4 | Overlap with 2d9edbe33ea9: keep the plan as it is. The shared work is `viewer/app/sessions.js` (session starts and the queue) and `machine/lib/native/tools.js`, which that thread was changing at the time. Merge its work in once it lands, and keep its move of queued user and context messages to `thread._base_held` working (overlap card 26a3f8a9-3c4c-ccc7-b278-587c958082d0) | Different parts of the same files | user |
| D5 | A report enters an open turn as a steer, reusing the queue entry, submit id and receipt it already has. One new hub module, `viewer/app/turn-input.js`, decides which entries may enter | Compared with (B) carrying the report in the next tool result, which needs a second delivery path and a new confirmation protocol, and (C) interrupting the turn, which kills its running commands. Widening `nativeCorrection` in place is a smaller diff but repeats the report test elsewhere | defaulted |
| D6 | Reports may enter an agent's first turn | A build sub-lead's first turn is normally its whole build, so the exclusion would leave the reported stall in place | defaulted |
| D7 | A lead turn that shows in chat is never joined. The planning draft proposed joining it with special marks so the answer still showed | The nudge already exists for other agents, and this drops the most fragile part of the draft | defaulted |
| D8 | A waiting shell command returns early, still running, when a message or report arrives. This also applies to the user's own mid-turn messages | One rule for both; answers come sooner | defaulted |
| D9 | Notices that a helper failed, died or stalled count as reports. Helper questions and cross-thread messages do not | A starter waits on a dead helper just the same. Questions carry extra reply rules and are a possible follow-up | defaulted |
| D10 | In two cases a report is announced instead of delivered into the open turn: a lead turn that shows in chat, and any Kimi or Antigravity agent. The agent is told to wrap up and gets the report when its turn ends (card a5347fee-0786-ff8d-3fa8-f7090a244b3a). IDEA.md, What good looks like, says so | Collin agreed: the chat stays clean, and the Kimi and Antigravity mid-turn call cannot be tested here | idea-change |
| D11 | A lead is told to wrap up in every turn, not only one that shows in chat; reports never enter a lead's open turn. Widens D7 and D10 (card 068ab027-18e2-ea21-6663-a4c05b94f95d) | Collin agreed. A lead's hidden turn can become visible part-way, and a mistake could hide a reply owed to them | idea-change |
| D12 | Kimi agents get the nudge in this round; delivering reports into their open turn is added in round 2 (card f0f3d267-e757-483d-5422-28f0bf663444). Corrects D10's reason: Kimi is installed here and its `initialize` answer advertises steering | The nudge covers Kimi meanwhile, and this Spec is reviewed | user |

## Spec

All of this applies only to agents without terminals (`transport: 'native'`). "Starter" is the
agent that started a helper. "Hold" is `active_completion_hold`, the hub's record of the open turn.

### 1. How a report arrives

A report stays one queue entry with one submit id and one receipt. Three routes, tried in this order:

| Route | When | What happens |
|---|---|---|
| **Join** | The starter is not a lead, its turn is open and every gate in section 3 passes | The hub submits the report into the open turn (a steer) |
| **Nudge** | The turn is open, but the report may not join it (section 4) | Tool results tell the agent that a report is waiting and to end its turn. The report stays queued |
| **Ordinary** | The turn has ended | Today's delivery, unchanged |

New hub module `viewer/app/turn-input.js` is the only owner of "may this entry enter the open
turn?". It takes over the body of `nativeCorrection` (`viewer/app/sessions.js:2405`) and keeps the
user-message rule exactly as it is.

```mermaid
flowchart TD
  A[A helper finishes, fails or stalls] --> B[Its report joins the starter's queue]
  B --> C{Is the starter still in a turn?}
  C -- no --> D[Deliver it now, as today]
  C -- yes --> E{"Is the starter a lead,<br/>or on Kimi or Antigravity?"}
  E -- no --> F[Send it into the open turn]
  F --> G[A waiting command returns early and keeps running]
  G --> H[The agent acts on the report in the same turn]
  E -- yes --> I[Tell the agent that news is waiting]
  I --> J[It wraps up and ends its turn]
  J --> D
  F -- the turn had just ended --> D
```

### 2. Which entries count as a report

`turnInput.isHelperReport(entry)` is true for:

| Entry | Recognised by |
|---|---|
| Result cards, reviewer, verifier and researcher final messages, planning notices | `source: 'result'` |
| Helper ended, or ended leaving work to recover | `source` `helper_exit_notice` or `helper_recovery_notice` |
| Helper failed, stalled, went quiet or could not start | `source: 'app'`, `about` names a session in the thread, and `quiet !== 'agent'` |

Set `about` where these app notices are created: `tell` and `tellBusyQueue` (`quiet.js:75-97`), the
turn-failed notice (`sessions.js:4147`) and the notice at `sessions.js:5219`. Never recognise one by
its text. Everything else is out, including helper questions and cross-thread messages
(`source: 'session'`), "Continue.", carry-on prompts, restart and initialization context,
consultations, follow updates and recovery handoffs.

**Order.** Reports go in queue order, each its own submit, the next only once the previous one has
settled. Give a report an `id` when it is reserved if it has none.

### 3. When a report may join

**Never for a lead,** of any kind and in any turn: a lead gets the nudge. For every other role, each
gate `nativeCorrection` applies today, including `canDeliver`, with these differences:

- The live-lead check and `isSendNowBlocked` do not apply. The latter counts the thread's lead as an
  unresolved "other lead" whenever that lead's own turn is open (`lead-input.js:186`), which would
  block a sub-lead's report while the user chats with the lead. `canDeliver` still holds back a
  session that is itself restarting, stopping, compacting or on hold.
- The runner must advertise `report_steer` (section 7).
- **The first turn counts.** A start sends role and brief in one submit, so a build sub-lead's first
  turn is normally its whole build, with `initial_role: true` (`lead-input.js:1673-1686`). Reports
  ignore that exclusion; the user-message rule keeps it. While a paged handoff is unacknowledged the
  runner refuses with `input pending`, and the report stays queued.

**On acceptance.** Compare the receipt's turn with the expected turn id saved on the reservation, not
with the current hold, which the turn's own end may already have cleared. Live answers and replayed
receipts follow the same rule.

- *Same turn:* the report did not start this turn, so it changes nothing about it. Leave the hold,
  last-turn source, `owes_reply`, `awaiting_answer`, `quiet_check_at`, `turn_started_at` and
  `beginTurn` (`sessions.js:2258-2269`) alone. If the receipt also carries the turn's completion,
  apply that completion as the original input's: do not pass the report as `settlingEntryId` or
  `settlingEntrySource` (`sessions.js:2237`). Keep the report's own bookkeeping: leave the queue,
  record it as sent with its submit id, and do the delivery steps its kind already has (recovery
  notice custody, private comparison entries, `quiet_starter_at`).
- *A different turn* (Claude may do this when the old turn has just ended): today's rules for an
  ordinary delivery.

The report's text is unchanged, so it and any reply to it stay hidden. A pending or refused join sets
no `delivery_error`.

### 4. The nudge

Used when the runner advertises `report_notice`, the turn is open, and the report would otherwise pass
but its starter is a lead or its provider cannot steer (Kimi, Antigravity). A lead in a follow-update
turn is not nudged. A `quiet: 'starter'` notice causes no nudge: it is withdrawn when the helper moves
again, and the agent would wrap up for nothing. Skip such notices and announce the first other report
in the queue.

1. The hub calls a new machine route with the launch identity and exact turn id. No report text, no
   submit id, nothing reserved. It returns `{ noted: true }`, or 409 for a stale turn. The call carries
   a stable key for the entry: the one `queueHeadKey` (`delivery-checks.js:14`) already derives, since
   result cards have no entry id.
2. It goes through the same owner admission as a submit (`owners.js` `command`, which needs the new
   operation on its allowed list). The runner checks the turn, sets a flag and wakes an open shell
   wait (section 6). The hub repeats the call on queue retry (5 s), so a lost call or a restart heals
   itself. A repeat of a key already seen in that turn does not wake again.
3. While the flag is set, each successful tool result in that turn gains one line: `[wc:reply-due] News from a
   helper is waiting. It reaches you when this turn ends. Finish what you are doing and any command
   you still need, give the user any answer you owe, then end your turn.` The flag is read when the
   tool **returns**, not when it starts as today's reminders are (`tools.js:809-817`), so the wait that
   the nudge ends carries the line itself. The prefix is one `foldResults`
   (`connectors/hub-common.js`) already strips from chat. It must not depend on `reportsText`, which
   Kimi and Antigravity lack.
4. The flag clears when the turn settles. Ordinary delivery then applies.

### 5. The reply reminder

`machine/lib/native/reply-due.js` tells the agent to answer "the user's message" after any accepted
steer (`runner.js:200-205`). The steer command for a report carries `report: true`, saved on its
journal reservation and added to the payload hash only when present, as `follow` is
(`protocol.js`). An accepted report adds no reminder and neither clears nor renews one already owed.

### 6. Promptness

`wheelchair_shell_wait` and the first poll of `wheelchair_shell` race only job exit and a timer
(`shell.js:54-67,98-109`). Add a per-turn wake:

- **Trigger:** the runner writing any steer, or the first nudge call for a report. Not acceptance:
  Claude may confirm only at the next tool boundary, which would deadlock with the wait.
- **Effect:** the open poll returns at once with `running: true`. The job is not touched.
- **Latch:** with no poll open, one wake is remembered for the next poll of that turn, used once and
  cleared when the turn settles.

**Bound, stated in the docs:** a Wheelchair shell wait ends within about one second of the report
being sent or announced. Any other Wheelchair tool ends at its own limit, at most 95 seconds
(`tools.js:843-847`). The model's current step, and any command run by the provider's own built-in
tool, come on top.

### 7. Machine and mixed versions

- Admission (`machine/lib/native/lead.js:157-175`) accepts `send_now` for kind `user`, or for any
  other kind with `report: true`. The machine does not judge which report qualifies.
- The runner, not the adapter list alone, adds `report_steer` (only when its adapter steers) and
  `report_notice` to its reported capabilities. A running runner outlives a machine update, so an old
  one lacks them and keeps today's delivery. The hub reads capabilities as recorded at start; a
  session started before the update therefore also keeps today's delivery. No refresh is added.
- A 409 `invalid steering target` comes only from an older machine service, before anything is
  written: treat it as no effect.

### 8. Races and failures

| Case | Rule |
|---|---|
| Turn ends between admission and write | `stale turn`, no effect. Clear the reservation; ordinary delivery follows |
| Runner refuses (busy, input pending, permission open) | Same; retried later with a new submit id |
| Codex answers `turn/steer` with an error | Code `-32600` (invalid request) covers no active turn, wrong turn, a turn that cannot be steered and bad input, all decided before the input is taken (`turn_steer_inner` in Codex 0.178.0): emit `refused`. Today it stays `uncertain` and blocks all later input. Any other error, or no answer, stays `uncertain` |
| Pi reports a failed steer, or answers after the turn ended | Today both throw and can end the runner (`connectors/pi/native.js`). A failed steer is `refused`; a late success settles the receipt without failing the runner. Interrupt and submit keep today's handling |
| Reply lost; hub or machine restart | The reservation is saved before the call and the same submit id is reconciled from the journal. A new id only after proof of no effect |
| The hub stopped before the call went out, or a refusal that is not journalled lost its reply | Today a live runner with no journal row answers `pending` for ever (`machine/lib/native/lead.js:113-154`). For a mid-turn submit whose id has no row, the machine now adds `recorded: false` and the current turn id to that answer, both from one reply of the live runner (a missing row read from disk proves nothing and stays `pending`). **Saved expected turn still open:** ordinary dispatch sends the same id, payload and expected turn again, through every admission check a first try has, never from receipt reconciliation (`sessions.js:2371,5690`). The journal returns the first receipt for a repeated id, so this cannot deliver twice. **No longer open:** clear the reservation, and ordinary delivery follows with a new id. A steer for an ended turn is always refused before it is written, so a late first try cannot also land. Retired and restarting sessions keep their existing rules. This covers the user's mid-turn messages too |
| Journal row exists, still uncertain | The report stays reserved, is never resent, and holds the queue until settled |
| A quiet helper moves again or finishes while its notice is being sent | `quiet.reset` (`quiet.js:438`) must not remove an entry with an unresolved receipt. If the try had no effect, drop the notice then |
| Mid-turn refusal of a recovery notice | `refusedReceipt` and `definitiveRefusal` (`helper-recovery.js:178-190`) treat native no-effect as final. For a mid-turn try it is not final: keep the notice and its custody |
| Starter stopped or replaced | Existing helper recovery and ended-lead queue rules |
| Compaction, permission or open prompt | Existing gates hold the report; no nudge |
| Report from a historical comparison round | Still never queued (`sessions.js:1492-1515`) |

### 9. Wording for agents

Agents in terminals read the same role files, so the text must be true for both. `protocol/app/cards.md`
owns it, beside "What reaches a session":

> After you start a helper, carry on with other work you have. When only its report is left to wait
> for, end your turn. Never poll for it or hold a turn open. A report may reach you during your turn
> or after it ends. If it arrives during your turn, act on it at your next step. It needs no reply in
> chat, but an answer you already owe the user is still due.

| File | Change |
|---|---|
| `protocol/app/cards.md` | The text above; correct "The app types it into that session when its turn ends" |
| `protocol/app/sub-lead.md` (~27-30) | Point to that rule; keep the separate rule about an agent's own background work |
| `protocol/app/lead.md` | Point to it; keep "Dispatch, then end the turn" for planning assignments |
| `machine/lib/native/tools.js` (~748-754) | "The report arrives as a new message, during this turn or after it. Carry on with other work; if none is left, end your turn. Do not poll." Correct the nearby comment about the coordinator yielding |
| `tools.js` (~71-75) and `shellInstructions` in `machine/lib/native/lead.js` | A wait may return early with the job still running because a message or report arrived. Deal with it, then wait again on the same job |

### Owners

| Rule or saved field | Owner | Callers |
|---|---|---|
| May this entry enter the open turn; is it a report; join or nudge | `viewer/app/turn-input.js` (new) | `sessions.js`, `helper-recovery.js` |
| `about` on helper notices | the creator (`quiet.js`, `sessions.js`) | `turn-input.js` |
| Reservation, receipts, hold, same-id repeat | `viewer/app/lead-input.js` | `sessions.js`, `quiet.js` |
| Launch identity, allowed steer kinds, nudge request, `recorded` | `machine/lib/native/lead.js` | `machine/service.js` route |
| Allowed runner operations | `machine/lib/native/owners.js` | `lead.js` |
| Turn check, journal, `report` flag | `machine/lib/native/protocol.js` | `runner.js` |
| Reported capabilities | `machine/lib/native/runner.js` | hub |
| User reminder and waiting line | `machine/lib/native/reply-due.js` | `runner.js`, `tools.js` |
| Shell wake and latch | `machine/lib/native/shell.js` | `runner.js` |
| Provider refusal versus uncertainty | each adapter in `connectors/` | `runner.js` |
| Wording on waiting for helpers | `protocol/app/cards.md` | `sub-lead.md`, `lead.md` |

### Non-goals

Terminal delivery; helper questions or cross-thread messages mid-turn; the user's messages during a
first turn; the mid-turn calls of Kimi (round 2, D12) and Antigravity; interrupting a tool,
job or turn; merging reports; proving that a model acted on a report.

### Docs

`viewer/app/API.md` (joins and nudges), `machine/API.md` (report steer, nudge route, `recorded`,
capabilities, early shell return), `viewer/AGENTS.md` (row for `turn-input.js`), and `docs/guide/threads.md`
"What if a quiet agent does not get my queued messages?": say when a helper's report reaches a busy
agent and that a command wait can return early. Update its line in `docs/guide/README.md` and any moved
`Source:` lines.

### Validation

`machine/test/native-runner.test.js`:
1. A report steer is accepted once; the same id and payload returns the same receipt; a changed
   `report` flag conflicts.
2. A stale turn, unacknowledged handoff, open permission and follow turn refuse, with nothing written
   to the provider. A non-user steer without `report` still gets 409.
3. An accepted report adds no reminder and keeps one already owed.
4. A steer write ends an open shell poll while the job runs on to its normal exit. A wake with no
   poll open is used once. A repeated nudge for the same report does not wake again.
   A nudge that arrives after the poll opened is named in that poll's own result.
5. The waiting line appears for an adapter without `reportsText`, holds no report text, and is gone
   after the turn settles.
6. A Codex `-32600` steer error clears `inflight` and the next submit works; an internal error or no
   answer stays uncertain. An id with no journal row reports `recorded: false`.
7. A failed and a late Pi steer both leave the runner alive.

`viewer/test/app-durable-lead-delivery.test.js`, beside the direct-steer test:
1. A native sub-lead in its `initial_role` turn gets a queued result by `send_now` while the lead's own
   turn is open too; hold, turn start and reply debt are unchanged.
2. Two reports go separately and in order.
3. Every row of section 2 qualifies; a helper question and an agent's own reminder do not.
4. A lead, visible or hidden, gets a nudge call and no submit for a result card that has no entry id; a
   `quiet: 'starter'` notice causes none and does not hide a result queued behind it. Its open request stays unshared, its answer visible, and the report follows
   after the turn. A project lead's researcher report keeps today's visible reply.
5. A sub-lead's same-turn receipt that arrives with or after the turn's end still counts as same-turn,
   and the completion is applied once, as the original input's. Acceptance into a new turn is ordinary
   delivery.
6. A lost reply after acceptance settles by receipt with no second send. A reservation saved but never
   sent goes out with the same id, payload and turn after a hub restart if the turn is still open; if it
   ended meanwhile, the report arrives once by ordinary delivery. Later messages flow in both. A
   user message saved for a project lead that has since been retired is not sent.
7. A mid-turn refusal of a recovery notice keeps the notice and its custody. A quiet helper that
   finishes while its notice is pending leaves no stuck reservation.
8. Neither capability: ordinary delivery only. `report_notice` alone: nudge, report still queued.
9. A terminal sub-lead mid-turn with a queued result gets no submit or nudge until its turn ends, then
   exactly one, with unchanged text.

**Required proof**, `viewer/test/app-planning-remote-single.test.js` with `test-support/native-planning.js`
(its scripted builder ends right after `verifier_start`, and it has no `turn/steer` handler: add a
marker that holds the turn, and a handler that accepts every steer, recording text and expected turn id;
the worker's report may now arrive this way before the verifier starts. Keep the fixture's existing
`verified` marker working when the verdict arrives by steer, since two other tests wait on it):
1. The sub-lead starts its verifier and its turn stays open. The verifier finishes with known text.
2. Poll at 50 ms or less, with a deadline, for the steer record.
3. Before releasing the turn: no `turn/completed` was sent, the turn id is the original one, and the
   text arrived exactly once.
4. Release. The queue is empty, no later `turn/start` holds the report, and the chat JSON lacks it.

It must fail on the unchanged code at step 2. The same file also checks, through the real machine
handlers, that a nudge for a result card without an entry id reaches a lead's tool result, and that a
report whose accepted reply was lost is written to the provider once. A reservation that was never sent
is dispatched once with the same id, driven by the real `recorded: false` answer; if the turn ended
first, the report arrives by one ordinary delivery with a new id and the next message follows it.

```bash
node --test machine/test/native-runner.test.js
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js
npm --prefix viewer test -- test/app-planning-remote-single.test.js
```

### Suggested tasks

| Task | Owns | After |
|---|---|---|
| T1 Machine and connectors | `machine/lib/native/{lead,protocol,runner,reply-due,shell,tools,owners}.js`, `machine/service.js` (nudge route), `connectors/{codex,pi}/native.js`, their tests, `machine/API.md` | none |
| T2 Hub | `viewer/app/{turn-input,sessions,lead-input,quiet,helper-recovery}.js`, their tests, `viewer/app/API.md`, `viewer/AGENTS.md` | none; the contract is sections 3, 4, 7 and 8 |
| T3 Role text and guide | `protocol/app/{cards,sub-lead,lead}.md`, `docs/guide/` | T1, T2 |
| T4 Required proof | `test-support/native-planning.js`, `viewer/test/app-planning-remote-single.test.js` | T1, T2 |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | A real Codex and a real Claude sub-lead, each in a shell wait when a helper finishes: the report is used in the same turn and the job survives | planning |
| C2 | A real Codex steer sent as the turn ends: the report arrives once and the next message is accepted | planning |
| C3 | A real Antigravity agent whose helper finishes mid-turn: the waiting line appears, the turn ends, the report arrives once | planning |

## Review Rounds

### Round 1 — 2026-12-26

**Input:** `a45d96ddac14951172ebfb3c6910d45267972cdb`. **Outcome:** unclean.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | A project lead's researcher report could join a hidden turn and hide a reply Collin sees today | user-decision (D11) | No lead turn is joined (section 3, D11) |
| intent | minor | The nudge calls a stall notice a report | upheld | Neutral wording, section 4 |
| mechanics | blocking | `isSendNowBlocked` blocks a sub-lead's report while the lead's own turn is open (`lead-input.js:186`) | upheld | Gate dropped for non-leads, section 3 |
| mechanics | blocking | A reservation saved but never sent stays pending for ever (`machine/lib/native/lead.js:113-154`) | upheld | Same id and payload sent again when the journal has no row, section 8 |
| mechanics | blocking | Same-turn test uses a hold the turn's end may have cleared | upheld | Compare with the saved expected turn, section 3 |
| mechanics | blocking | `turn_visibility` does not prove a lead's current replies are hidden | user-decision (D11) | As the first row |
| mechanics | blocking | A project-lead report's `replies` trailer contradicts keeping joined replies hidden | user-decision (D11) | As the first row; ordinary delivery keeps its rule |
| mechanics | major | `quiet.reset` can remove a notice that holds a reservation (`quiet.js:438`) | upheld | Section 8 |
| mechanics | major | Completion handling and other acceptance effects are attributed to the report | upheld | Section 3, same-turn rule |
| mechanics | major | Not every Codex error proves no effect | upheld | Checked in Codex 0.178.0 source: only `-32600` is refused, section 8 |
| mechanics | major | After a machine rollback the old service refuses the steer and the reservation hangs | downgraded to minor | Needs a downgrade while an agent keeps running. One line in section 7 |
| mechanics | major | Result cards have no id for the nudge's repeat key | upheld | Existing derived key, section 4 |
| mechanics | major | Reminders are read before the tool runs, so an ended wait would not say why | upheld | Flag read on return, section 4 |
| mechanics | minor | T1 misses `machine/service.js` and `owners.js` | upheld | Tasks and Owners |
| mechanics | minor | The proof fixture must also accept the worker report's steer | upheld | Validation |
| mechanics | minor | Guide change conditional and index omitted | upheld | Docs |

### Round 2 — 2026-12-26

**Input:** `f553d2555d88137ec634aff76477a1c5f1eee089`. **Outcome:** unclean.

**Changed since Round 1:** `git diff a45d96dda f553d2555 -- docs/plans/prompt-helper-reports/`
- Section 1 and 3: leads never join; non-leads skip `isSendNowBlocked`; same turn is judged by the
  saved expected turn; which acceptance effects apply.
- Section 4: who is nudged, the repeat key, owner admission, neutral wording, flag read on return.
- Section 7: a 409 from an older machine service.
- Section 8: Codex `-32600` only; same-id repeat when the journal has no row; quiet notices with a
  pending receipt.
- Owners, Docs, Validation and Suggested tasks to match. IDEA.md and D11.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | User-first ordering has no case left now that leads never join | upheld | Cut from sections 2 and 8 and hub test 2 |
| intent | minor | A nudge can outlive a withdrawn quiet notice | upheld | No nudge for those notices, section 4 |
| mechanics | blocking | Hub test 5 needs empty-reply recovery, which only leads have | downgraded to major | A wrong test, not a wrong design. Rewritten for a sub-lead |
| mechanics | major | Resending from receipt reconciliation skips the dispatch checks | upheld | Goes through ordinary dispatch, section 8 |
| mechanics | major | Rare path: the runner dies between its reservation and the provider write | declined | Already handled: when a helper's exit is confirmed, `capture` (`helper-recovery.js:65-105`) moves the entry to its supervisor marked `uncertain` and empties the queue |
| mechanics | minor | Hub stub cannot prove one provider write | upheld | Real-handler check added to the required proof file |
| mechanics | minor | T2's real-route test depends on T1 | upheld | Moved to T4's file |
| mechanics | minor | Failed tool calls would not carry the line | upheld | "Successful" results only; the next one carries it |
| mechanics | minor | `verified` marker must survive delivery by steer | upheld | Required proof text |

### Round 3 — 2026-12-26

**Input:** `a9b2fe3efee6b1e2db06fd97a2d6d08ffe28e081`. **Outcome:** unclean.

**Changed since Round 2:** `git diff f553d2555 a9b2fe3ef -- docs/plans/prompt-helper-reports/`
- Section 2: user-first ordering cut. Section 4: no nudge for quiet notices; successful results only.
- Section 8: a same-id repeat goes through ordinary dispatch; "Known cost" cut.
- Validation: hub tests 2, 4, 5 and 6, and the required proof file.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | A never-sent reservation is stranded once its turn has ended | upheld | Section 8: cleared for ordinary delivery when the expected turn is no longer open; hub test 6 |
| mechanics | major | The same gap | upheld | As above |
| intent | minor | A quiet notice could hide a result queued behind it from the nudge | upheld | Section 4, hub test 4 |
| mechanics | minor | The real `recorded: false` answer is not tested end to end | upheld | Added to the required proof file |

### Round 4 — 2026-12-26

**Input:** `3c865d17fac4d6e4bbcbf0a1be28ddbf277cc867`. **Outcome:** clean.

**Changed since Round 3:** `git diff a9b2fe3ef 3c865d17f -- docs/plans/prompt-helper-reports/`
- Section 8: what happens to an id with no journal row, with the turn open or ended.
- Section 4: skip quiet notices and announce the next report.
- Validation: hub tests 4 and 6, and one real-handler check.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | The no-row rule lost its limit to mid-turn submits | upheld | Limit restored, section 8 |
| intent | minor | Rare path: row and turn read in two calls | upheld | The rule was new and one clause settles it: one runner reply |
| mechanics | minor | Rare path: the same; a row read from disk proves nothing | upheld | As above |
| mechanics | minor | Real `recorded: false` answer untested with the turn ended | upheld | Required proof file |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky. Machine and connectors: report steers, the nudge, shell wake, `recorded`, provider refusals | `machine/lib/native/{lead,protocol,runner,reply-due,shell,tools,owners}.js`, `machine/service.js` (nudge route), `connectors/{codex,pi}/native.js`, `machine/test/`, connector tests, `machine/API.md` | heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-3 | `node --test machine/test/native-runner.test.js` | done |
| T2 | tricky. Hub: which reports join, nudge or wait, and what acceptance changes | `viewer/app/{turn-input,sessions,lead-input,quiet,helper-recovery}.js`, viewer Node tests except T4's file, `viewer/app/API.md`, `viewer/AGENTS.md` | heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-2 | `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js` | done |
| T3 | Role text and guide | `protocol/app/{cards,sub-lead,lead}.md`, `docs/guide/` | heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-4 | Text matches Spec 9 and Docs; every moved `Source:` line checked | done |
| T4 | tricky. Required proof through the real hub and machine | `test-support/native-planning.js`, `viewer/test/app-planning-remote-single.test.js` | heavy (gpt-6.2-sol) | wc-c2933bae8877-worker-5 | `npm --prefix viewer test -- test/app-planning-remote-single.test.js`; fails on the unchanged code at step 2 | done |

## Log
- Planning draft ddd4821b-7aa6-b531-7395-dbc2eed87ab2 adopted with changes (D7). The lead checked its claims about first turns, Codex and Pi errors, admission, capabilities and the 5 s queue retry in source.
- MAP.md's Not checked list: helper notice sites were listed from every `enqueue(..., 'app')` call (Spec 2). Visibility and follow-through mixing no longer matters, because lead turns are never joined (D11). Provider behaviour came from a research report; real Codex and Claude runs are listed in Check Once Built.
- Review round 4 was clean. Ready check on hearth, 2026-12-26: hub and machine service answer; Codex 0.180.0 preflight passed; Claude 2.1.358, Pi 1.10.0, Kimi 2.11.0 and Antigravity 1.6.4 installed.
- 2026-12-26 — Contract given to T1 and T2. Submit: `report: true` beside `intent: 'send_now'` and `turn_id`, `kind` the entry's own source. Capabilities: `report_steer`, `report_notice`. Nudge: `POST /v1/lead-input/:name/report-notice` with `{ account, session_instance, pane_generation, turn_id, key }`, answered `{ noted: true }` or 409. An id the live runner has no row for: `disposition: 'pending'`, `recorded: false`, `current_turn_id` (a string or null).
- 2026-12-26 — Choice: the worker start tool runs every worker at the Heavy tier, so the Lane column says heavy without an escalation. All tasks go to one provider (gpt), whose workers can edit the large files in place.
- 2026-12-26 — Validation owners: C1, C2 and C3 are run by the sub-lead on the integrated build.
- 2026-12-26 — T1's first attempt (wc-c2933bae8877-worker, e5a9fb0b3) was sent back for one Pi case. Pi 1.10.0 answers a steer that arrives after its run settled with `started`, meaning a new run; the attempt recorded it on the old turn, leaving that run unseen. The brief had not named the case. Same tier, fresh session.
- 2026-12-26 — T1 accepted (band: self): I read the whole diff and re-ran its two suites; 124 of 124 and all of native-providers pass. Merged at 90198e3c3.
- 2026-12-26 — Choice: T1, Pi: a steer answered `started` opens a new turn and is accepted on it, which the hub treats as an ordinary delivery (Spec 3); `queued` and `handled` stay on the old turn.
- 2026-12-26 — Choice: T1, `protocol.js`: `detail: true` on the receipt operation asks for the `recorded: false` form; other callers still get null for an unknown id.
- 2026-12-26 — Choice: T1, `lead.js`: a live missing-row answer is returned at once instead of waiting. A malformed nudge key and a non-boolean `report` on a mid-turn message are HTTP 400.
- 2026-12-26 — Choice: T1, `reply-due.js`: the set of nudge keys seen in a turn is also its waiting flag.
- 2026-12-26 — Choice: T1, `shell.js`: each open poll is registered by job and by turn, so one wake ends every open poll of the turn.
- 2026-12-26 — Choice: T1, `protocol.js`: only report steers are refused while a paged handoff is unacknowledged; the user's messages keep today's behaviour.
- 2026-12-26 — T1's wider machine run failed once in `service.test.js` (branch renaming, line 3634); alone that file passed 177 of 177. Outside this change; the full run will show it again if it is real.
- 2026-12-26 — Resumed by wc-c2933bae8877-sub-lead-3 after a usage limit stopped sub-lead-2. T1 stands as accepted; T2's worker was live and kept.
- 2026-12-26 — T2 accepted (band: self): I read the whole diff and re-ran the durable delivery and quiet suites (274 of 274) on the combined code. Its result (card 15c9d4e71e96721624f9d44c5e211d8b) came through the lead. Merged at c7a2fe108 with the branch merge, because the merge tool only accepts workers the caller started.
- 2026-12-26 — T2's quiet suite needed a rerun because of "replayed result delivery leaves a later stall untouched" (`app-quiet.test.js:1190`). It is unreliable without this change too: under load it failed 22 of 80 runs on the old hub code and 21 of 80 with T2. Not part of this change.
- 2026-12-26 — With T1 and T2 merged, four "guarded native build" tests in `app-planning-remote-single.test.js` fail: the scripted Codex never answers a steer, and the scripted Claude coordinator ends its turn on one. Fixture gaps, given to T4.
- 2026-12-26 — Choice: T2, `turn-input.js`: only one nudge call per thread, launch and turn is outstanding at a time; the next queue wake may call again.
- 2026-12-26 — Choice: T2, `turn-input.js`: a user message that may be steered goes before a nudge to the same lead.
- 2026-12-26 — Choice: T2, `sessions.js`: an account limit also suppresses nudges, without saving anything.
- 2026-12-26 — Choice: T2, `sessions.js`: `about` on app notices is left out of the public queue.
- 2026-12-26 — Choice: T2, `lead-input.js`: a new private state, `mid_turn_unrecorded`, marks a reservation the live runner has no row for; only that state may be sent again.
- 2026-12-26 — Choice: T2, `lead-input.js`: a withdrawn quiet notice stays in the queue until its receipt settles.
- 2026-12-26 — Choice: T2, `sessions.js`: when a receipt has no turn id, only non-report input falls back to the expected turn.
- 2026-12-26 — C1, Codex half: passed on 2c4b5f442's product code (Codex 0.180.0, throwaway hub and machine state). One turn throughout; the worker's report was steered in and accepted at 47.9 s while the sub-lead waited on a shell job, used by a tool call at 53.9 s, and the job ran to its normal end at about 117 s.
- 2026-12-26 — C2: passed. 30 report steers aimed at the end of short real Codex turns: 21 joined, 6 were stopped by the runner as `stale turn`, 3 were refused by Codex itself (`-32600`). Refused ones went out as ordinary input with a new id. Every report was answered exactly once and every later input was accepted.
- 2026-12-26 — C3: passed (Antigravity 1.6.4, gemini-4-neon). The nudge went out at 61.2 s, the waiting line appears once in the agent's transcript, its turn ended at 64.3 s, and the report arrived once in the next turn.
- 2026-12-26 — C1, Claude half: not run yet. The test setup's personal Claude account is at its 5-hour limit until 15:20 Pacific. Run it before verification closes; script kept outside the repository.
- 2026-12-26 — T4 accepted (band: self): I read the whole diff and re-ran the full file on the merged code. Test 1 fails at the steer poll on ac65195b1, and each of tests 3 to 6 fails with its product line broken. Merged at a3003d535.
- 2026-12-26 — Choice: T4, `native-planning.js`: turn recording is switched on by a marker file, and the held-builder case opens the verification round directly; the existing build tests still cover worker start, merge and cleanup.
- 2026-12-26 — Choice: T4, `app-planning-remote-single.test.js`: the lead's report with no entry id comes from a real scripted mapper; the proof tests set the hub's existing queue retry setting to 100 ms.
- 2026-12-26 — Choice: T4, `app-planning-remote-single.test.js`: connection cuts are made in the machine's own HTTP handler, before it runs or after it has answered.
- 2026-12-26 — T3 accepted (band: scout; read by me, since this session has no scout tool). I compared the role text with Spec 9 word for word, compared 224 moved guide citations with the merge base, and spot-checked their targets. Merged at ab178967b.
- 2026-12-26 — T3's wide runs failed in three files outside its boundary: the unreliable quiet test above; `app-planning-remote-single.test.js`, on a branch without T4 (28 of 28 with it merged); and four `service.test.js` cases that passed 177 of 177 alone. The full run covers all three again.
- 2026-12-26 — Choice: T3, `cards.md`: the sentence on terminal timing sits directly under the Spec's paragraph, and the `message` and `result` descriptions link to that section.
- 2026-12-26 — Choice: T3, `lead.md`: the pointer sits in the list of helpers a lead may start.
- 2026-12-26 — Choice: T3, `docs/guide/threads.md`: the new text follows the inactivity text.
- 2026-12-26 — Choice: T3, `docs/guide/`: citations that were already out of date were re-pointed at the lines that state the claim.
- 2026-12-26 — C1, Claude half: passed on ab178967b's product code (Claude 2.1.358). One turn throughout; the report was accepted at 45.2 s during a shell wait, used by 48.0 s, and the job ran to its normal end. C1, C2 and C3 are complete.
- 2026-12-26 — Verification 1: PASS, no gaps and no rare paths. The full run on 3cc85a05f is covered: its two failures happen on a09eb0b3c with the same test and error, and a repeat of the command passed every suite. Evidence is in COMPLETION.md.
