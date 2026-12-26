---
slug: prompt-helper-reports
status: ready-for-review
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
| W2 | Delivering a result to a lead mid-turn makes the turn private and marks its open requests shared (`viewer/app/follow-through.js:153-174`) | A reply Collin is waiting for must stay visible | no | Spec 3: a visible lead turn is never joined |
| W3 | Input during an agent's first turn is excluded (`hold.initial_role`) | Whether a sub-lead does its build in that turn, which would leave the main case unfixed | no | Confirmed: the first turn is normally the whole build. Spec 3 |
| W4 | A helper that fails or dies sends an app notice, not a result | A starter waiting mid-turn needs these too | no | Spec 2 |
| W5 | The Kimi and Antigravity mid-turn call is known from published documents only; Kimi is not installed here, and Google does not name the call | What we can rely on, and what happens when it is missing | no | Not used in this round; Spec 4 (D10) |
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

## Spec

All of this applies only to agents without terminals (`transport: 'native'`). "Starter" is the
agent that started a helper. "Hold" is `active_completion_hold`, the hub's record of the open turn.

### 1. How a report arrives

A report stays one queue entry with one submit id and one receipt. Three routes, tried in this order:

| Route | When | What happens |
|---|---|---|
| **Join** | The starter's turn is open and every gate in section 3 passes | The hub submits the report into the open turn (a steer) |
| **Nudge** | The turn is open, but the report may not join it (section 4) | Tool results tell the agent that a report is waiting and to end its turn. The report stays queued |
| **Ordinary** | The turn has ended | Today's delivery, unchanged |

New hub module `viewer/app/turn-input.js` is the only owner of "may this entry enter the open
turn?". It takes over the body of `nativeCorrection` (`viewer/app/sessions.js:2405`) and keeps the
user-message rule exactly as it is.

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

**Order.** An eligible direct message from the user goes first. Then reports in queue order, each
its own submit, the next only once the previous one has settled. Reports may pass an entry the user
marked for the next turn. Give a reported entry an `id` when it is reserved if it has none.

### 3. When a report may join

Every gate `nativeCorrection` applies today, including `canDeliver`, with these differences:

- Any native role may receive one. A lead must still be the thread's current live lead.
- The runner must advertise `report_steer` (section 7).
- **The first turn counts.** A start sends role and brief in one submit, so a build sub-lead's first
  turn is normally its whole build, with `initial_role: true` (`lead-input.js:1673-1686`). Reports
  ignore that exclusion; the user-message rule keeps it. While a paged handoff is unacknowledged the
  runner refuses with `input pending`, and the report stays queued.
- Not in a follow-update turn.
- **Lead only:** the turn must be hidden (`turn_visibility === 'private'`) with no request of the
  user's delivered in it (no follow-through record for this lead with `delivered_at` and no
  `ended_at`). Any other lead turn, including one of unknown visibility, gets the nudge.

**On acceptance into the same turn** (the receipt's turn equals the hold's turn): remove the entry,
record it as sent, and leave everything else about the turn alone. That means the hold,
`turn_visibility`, last-turn source, `owes_reply`, `awaiting_answer`, `turn_started_at`,
`beginTurn` (`sessions.js:2258-2269`), follow-through records (skip `delivered`,
`follow-through.js:153`), queued follow-through continuations and the idle-lead reminder.

**On acceptance into a new turn** (Claude may do this when the old turn has just ended): apply
today's rules for an ordinary hidden delivery.

A joined report keeps today's text, starting `[wc:from <session>]`, so its input and any reply to it
stay hidden. A pending or refused join sets no `delivery_error`.

### 4. The nudge

Used when a report passes every gate except the provider's steer capability or the lead-only rule,
and the runner advertises `report_notice`. In practice: Kimi and Antigravity agents, and a lead whose
turn is visible.

1. The hub calls a new machine route with the launch identity and exact turn id. No report text, no
   submit id, nothing reserved. It returns `{ noted: true }`, or 409 for a stale turn.
2. The machine checks identity as it does for a submit. The runner checks the turn, sets a flag and
   wakes an open shell wait (section 6). Repeating the call is harmless, and the hub repeats it on
   queue retry (5 s), so a lost call or a restart heals itself. A repeat for the same waiting report
   does not wake again: the call carries the entry's id as an opaque key.
3. While the flag is set, each tool result in that turn gains one line: `[wc:reply-due] A helper's
   report is waiting. It reaches you when this turn ends. Finish what you are doing and any command
   you still need, give the user any answer you owe, then end your turn.` The prefix is one
   `foldResults` (`connectors/hub-common.js`) already strips from chat. It must not depend on
   `reportsText`, which Kimi and Antigravity lack.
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
- Without `report_steer` a steer-capable session of a non-lead role gets the nudge if
  `report_notice` is present, else ordinary delivery.

### 8. Races and failures

| Case | Rule |
|---|---|
| Turn ends between admission and write | `stale turn`, no effect. Clear the reservation; ordinary delivery follows |
| Runner refuses (busy, input pending, permission open) | Same; retried later with a new submit id |
| Codex answers `turn/steer` with a JSON-RPC error | Its documentation says the request then fails with no active turn. Emit the receipt as `refused`. Today it stays `uncertain` and blocks all later input. A missing or unreadable answer stays `uncertain` |
| Pi reports a failed steer, or answers after the turn ended | Today both throw and can end the runner (`connectors/pi/native.js`). A failed steer is `refused`; a late success settles the receipt without failing the runner. Interrupt and submit keep today's handling |
| Reply lost; hub or machine restart | The reservation is saved before the call and the same submit id is reconciled from the journal. A new id only after proof of no effect |
| Receipt still pending | The report stays reserved, is never resent, and holds the queue until settled |
| Mid-turn refusal of a recovery notice | `refusedReceipt` and `definitiveRefusal` (`helper-recovery.js:178-190`) treat native no-effect as final. For a mid-turn try it is not final: keep the notice and its custody |
| Starter stopped or replaced | Existing helper recovery and ended-lead queue rules |
| Compaction, permission or open prompt | Existing gates hold the report; no nudge |
| Report from a historical comparison round | Still never queued (`sessions.js:1492-1515`) |

Known cost: between writing a report to Claude and its confirmation, the user's next message waits
for that receipt, normally until the current tool ends. The wake keeps this short.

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
| Reservation, receipts, hold | `viewer/app/lead-input.js` (unchanged rule) | `sessions.js` |
| Launch identity, allowed steer kinds, nudge admission | `machine/lib/native/lead.js` | machine routes |
| Turn check, journal, `report` flag | `machine/lib/native/protocol.js` | `runner.js` |
| Reported capabilities | `machine/lib/native/runner.js` | hub |
| User reminder and waiting line | `machine/lib/native/reply-due.js` | `runner.js`, `tools.js` |
| Shell wake and latch | `machine/lib/native/shell.js` | `runner.js` |
| Provider refusal versus uncertainty | each adapter in `connectors/` | `runner.js` |
| Wording on waiting for helpers | `protocol/app/cards.md` | `sub-lead.md`, `lead.md` |

### Non-goals

Terminal delivery; helper questions or cross-thread messages mid-turn; the user's messages during a
first turn; the undocumented or untested mid-turn calls of Kimi and Antigravity; interrupting a tool,
job or turn; merging reports; proving that a model acted on a report.

### Docs

`viewer/app/API.md` (joins and nudges), `machine/API.md` (report steer, nudge route, capabilities,
early shell return), `viewer/AGENTS.md` (row for `turn-input.js`), and `docs/guide/threads.md` "What if a
quiet agent does not get my queued messages?" if its statements change, with moved `Source:` lines.

### Validation

`machine/test/native-runner.test.js`:
1. A report steer is accepted once; the same id and payload returns the same receipt; a changed
   `report` flag conflicts.
2. A stale turn, unacknowledged handoff, open permission and follow turn refuse, with nothing written
   to the provider. A non-user steer without `report` still gets 409.
3. An accepted report adds no reminder and keeps one already owed.
4. A steer write ends an open shell poll while the job runs on to its normal exit. A wake with no
   poll open is used once. A repeated nudge for the same report does not wake again.
5. The waiting line appears for an adapter without `reportsText`, holds no report text, and is gone
   after the turn settles.
6. A Codex steer error clears `inflight` and the next submit works; no answer stays uncertain.
7. A failed and a late Pi steer both leave the runner alive.

`viewer/test/app-durable-lead-delivery.test.js`, beside the direct-steer test:
1. A native sub-lead in its `initial_role` turn gets a queued result by `send_now`; hold, turn start
   and reply debt are unchanged.
2. The user's direct message goes before two reports; reports go separately and in order; a next-turn
   message stays queued.
3. Every row of section 2 qualifies; a helper question and an agent's own reminder do not.
4. A visible lead turn gets a nudge and no submit; its open request stays unshared and its answer
   visible; the report follows after the turn. A hidden lead turn is joined and nothing shows. A
   hidden turn holding a delivered user request gets the nudge.
5. Acceptance into a new turn has ordinary hidden-delivery state.
6. A lost reply then hub retry: same id, one machine write.
7. A mid-turn refusal of a recovery notice keeps the notice and its custody.
8. Neither capability: ordinary delivery only. `report_notice` alone: nudge, report still queued.
9. A terminal sub-lead mid-turn with a queued result gets no submit or nudge until its turn ends, then
   exactly one, with unchanged text.

**Required proof**, `viewer/test/app-planning-remote-single.test.js` with `test-support/native-planning.js`
(its scripted builder ends right after `verifier_start`, and it has no `turn/steer` handler: add a
marker that holds the turn, and a handler recording text and expected turn id):
1. The sub-lead starts its verifier and its turn stays open. The verifier finishes with known text.
2. Poll at 50 ms or less, with a deadline, for the steer record.
3. Before releasing the turn: no `turn/completed` was sent, the turn id is the original one, and the
   text arrived exactly once.
4. Release. The queue is empty, no later `turn/start` holds the report, and the chat JSON lacks it.

It must fail on the unchanged code at step 2.

```bash
node --test machine/test/native-runner.test.js
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js
npm --prefix viewer test -- test/app-planning-remote-single.test.js
```

### Suggested tasks

| Task | Owns | After |
|---|---|---|
| T1 Machine and connectors | `machine/lib/native/{lead,protocol,runner,reply-due,shell,tools}.js`, the nudge route, `connectors/{codex,pi}/native.js`, their tests, `machine/API.md` | none |
| T2 Hub | `viewer/app/{turn-input,sessions,lead-input,follow-through,quiet,helper-recovery}.js`, their tests, `viewer/app/API.md`, `viewer/AGENTS.md` | none; the contract is sections 3, 4 and 7 |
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

**Input:** `a45d96ddac14951172ebfb3c6910d45267972cdb`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
- Planning draft ddd4821b-7aa6-b531-7395-dbc2eed87ab2 adopted with changes (D7). The lead checked its claims about first turns, Codex and Pi errors, admission, capabilities and the 5 s queue retry in source.
- MAP.md's Not checked list: helper notice sites were listed from every `enqueue(..., 'app')` call (Spec 2). Visibility and follow-through mixing no longer matters, because visible lead turns are never joined (D7). Provider behaviour came from a research report; real Codex and Claude runs are listed in Check Once Built.
