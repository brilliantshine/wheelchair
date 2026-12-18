---
slug: restart-special-leads
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-18
---

# Restart the personal assistant and project leads

**Idea:** `IDEA.md` (mode: two-part). **Map:** `MAP.md`.

## Open Questions

(None.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Open question/needs cards from the old lead | Ordinary special restart retracts them (`threads.js:759`) | no | Settled by D4 |
| W2 | Restart during project-lead follow recovery, a scheduled run or a delegation | Must not lose or duplicate follow updates or leave runs half-settled | no | Settled by D5 |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode is two-part | Collin picked it on the mode card | user |
| D2 | Restart for a running assistant or project lead appears in the chat popup and on the Agents screen (not the project lead's thread page) | Collin picked it: the popup is where he notices a stuck lead; the Agents screen matches normal threads | user |
| D3 | Open the existing live-restart operation (`viewer/app/live-restart.js`) to special threads through a "special profile" gated on `special(thread)`, rather than a new stop-then-restart path. Alternatives compared: (b) stop the lead then run the stopped special restart (`threads.restartLead`); (c) generalise project-lead follow recovery | Live restart already persists stop intent, confirms the exact stop, holds input, reserves and adopts the replacement, recovers after a crash and replays by attempt id. (b) would need its own durable fence, input hold, crash reconciliation and attempt replay to meet "nothing lost", and would be a second restart state machine; (c) does not cover the assistant. Trade-off: touches hardened code, so every change is gated on `special(thread)` and normal-thread behaviour is unchanged. Reopened if (a) turns out to need machine changes for machine `hub` | defaulted (design comparison) |
| D4 | A live restart of a special lead keeps open question/needs cards open and carries queued card answers to the new lead; the stopped special restart keeps retracting as today | Matches normal live restart and IDEA's "nothing lost": Collin's pending decisions survive the swap | defaulted |
| D5 | Live restart of a project lead is refused while follow recovery is pending/active or a follow update is uncertain; follow delivery and scheduled runs do not submit to a lead held for restart; follows, schedules and delegations are thread records and carry over untouched | Keeps the two durable operations mutually exclusive (follow recovery already refuses during a pending live restart) and prevents lost or duplicated updates | defaulted |
| D6 | No mockups: the only visible change is a Restart button and pending/error text in the existing chat popup, reusing the Agents screen's confirm pattern | Trivial visible part | defaulted |

## Spec

Two kinds of lead are "special" (`viewer/app/assistant.js:7`): the personal assistant
(`thread.assistant`, machine `hub`, project `null`) and a project lead (`thread.project_lead`).
Today a running special lead cannot be restarted. This change lets Collin restart one while
it runs, using the same live-restart operation normal threads use (D3). Every new rule is
gated on `special(thread)`; normal-thread restart behaviour and the stopped special restart
(`threads.restartLead`) stay as they are, except where an item below says otherwise.

### S1. Admission (`viewer/app/live-restart.js`)
- Remove the special refusals in `canAcceptHeldInput` (~:88), `isEligibleLead` (~:132),
  outgoing-delivery recovery (~:1126) and `startOrReplay` (~:1868). Replace with:
  - **Assistant:** requires the assistant setting on (`assistant.isOn`). Skips
    `projectAdmission`, project-removal and project-dispatch checks (no project).
  - **Project lead:** requires `project-lead.js` current/eligible (generation current, project
    leads on, project not disconnected or being removed), via the existing guard functions.
  - **Both:** refuse with a 409 and a plain message while follow recovery is pending or
    active or a follow update is uncertain (`project-follow-recovery.js`
    `hasPendingRecovery`/`hasActiveRecovery`/`hasUncertainFollowUpdate`; message names Resume
    chat), while `thread.stop_pending` or `thread._queued_start` is set, and under every
    existing refusal (already pending, succession, account switch, archived, handed off,
    launch evidence).
  - Special threads do not need `thread.worktree`; all other launch-evidence checks stay.
- `restart_eligible` on the Agents payload (`viewer/app/agents.js:96`, polling facts) follows
  the same eligibility, so a live special lead shows the Agents **Restart lead** button.

### S2. Stay eligible while pending (`checkPermanentEligibility`)
- For special threads, also retire the restart (no replacement launched or adopted) when the
  assistant is switched off or the project lead is retired/disconnected while it is pending.

### S3. Input during the swap
- `routes.js` message handler: for a special thread with a pending live restart, queue the
  message to the held target (`liveRestart.heldQueueTarget`) and start nothing. This check
  comes before the project-lead "no live lead → `projectLead.message`" branch and before the
  assistant's 409 "no live lead".
- `project-lead.js` entry points that start or reshuffle a lead (`message`, `startQueued`,
  `recover`, `startLead`, `requestAutoGroup`, and `consolidateQueues` callers) return without
  starting and keep the queue while `liveRestart.isPending(thread)`. `requestAutoGroup`
  reports it as a skipped request.
- Card presses during the swap follow live restart's existing rules for presses that need a
  live lead.

### S4. Queue migration and cards (`viewer/app/threads.js`)
- Add a live-special mode to `migrateEndedLeadQueues` / `filterLeadQueueItems`, passed by
  `live-restart.migrateWithUnresolvedPreserved` when `special(thread)`. In that mode:
  - queued `source: 'card'` entries are kept, with provenance (`attachCardDecisionProvenance`);
  - `follow_update` entries are kept;
  - old context, initialize, follow-through and `auto_group` entries are still dropped;
  - open question/needs cards are **not** retracted (the retraction at ~:756-760 is skipped).
- The stopped special restart's filtering and retraction are unchanged.
- The special restart context (`restartContextState`) for a live restart adds `open_cards`:
  id, kind and question/title of each unanswered, unretracted, unreplaced question/needs card,
  so the new lead knows what a later `[card <id>] ...` press refers to.

### S5. Adoption (`live-restart.js`)
- For project leads, adoption copies `follow_update_protocol` from the start receipt and sets
  `consultation_supported` from `project_lead_consultation`, as follow recovery's
  `commitReplacement` does. Without this, scheduled runs stop with "Restart the project lead
  to run scheduled work" (`project-schedule.js` `rowState`). If the receipt for that start
  does not carry these fields, obtain them the way the ordinary project-lead start does.
- After adoption and delivery, wake follow delivery for project leads
  (`project-follow-delivery.schedule`).
- `project-lead.js recordStart` stays as today.

### S6. Follow delivery and schedules during the hold
- Follow delivery (`project-follow-delivery.js`) and scheduled-run reservation
  (`project-schedule.js` `reserveInPlace`) do not submit to a lead whose session carries
  `restart_hold`, or to the reserved replacement before adoption. The schedule row shows
  "Waiting for the project lead to restart" meanwhile. Delivery resumes on adoption (S5).
- A scheduled run already running when the old lead stops settles once through the existing
  stop/turn-end path and is not repeated.
- Delegations (`thread._project_delegations`) and follows are thread records; the swap does
  not change them.

### S7. Chat popup (`viewer/pages/assistant-popup.js`)
- While the assistant or project lead is running and eligible, the popup offers **Restart**
  (with a confirm step, like the Agents screen's). It posts `POST <thread>/restart` with
  `expected_lead` (the current lead's name) and a fresh `attempt_id`, and reuses that attempt
  id on retry after a lost reply.
- While the restart is pending the popup shows "Restarting…" and messages typed meanwhile
  queue ("Message will queue until the new lead is ready"). A refusal or failure shows its
  message in the popup.
- The hub exposes to the popup whatever it reads to show eligibility and the latest outcome
  (the same public fields Agents uses: `restart_eligible`, `restart`), since `routes.js
  clean()` strips `_live_restart`.
- The existing stopped-lead Restart button stays.

### S8. Agents screen (`viewer/pages/agents.js`)
- No new UI: the existing live **Restart lead** button, confirm and progress panel appear for
  special leads once S1 makes them eligible. Their display names stay "Personal assistant"
  and "Project lead for <project>".

### Non-goals
- No change to normal threads' live restart, the stopped special restart, or the project
  lead's thread page (D2).
- No automatic restart of a stuck lead.
- No live restart that takes over a pending follow recovery (refused instead, S1).

### Validation
Targeted commands (the whole-suite full run is the pusher's):

```bash
npm --prefix viewer test -- test/app-live-restart.test.js
npm --prefix viewer test -- test/app-restart-queue.test.js
npm --prefix viewer test -- test/assistant.test.js
npm --prefix viewer test -- test/project-lead.test.js
npm --prefix viewer test -- test/app-follow-up-recovery.test.js
npm --prefix viewer test -- test/app-agents.test.js
npm --prefix viewer run test:browser -- app-views.spec.js
```

New or extended tests must show:
- S1: a live assistant and a live project lead are eligible and restart end to end; refusals
  for follow recovery pending/uncertain, `stop_pending`, assistant off; a normal thread's
  admission is unchanged.
- S2: switching the assistant off mid-restart retires the replacement instead of adopting it.
- S3: a message sent to the assistant and to a project lead during the swap is queued and
  delivered to the replacement; project-lead `message`/`startQueued`/`recover`/
  `requestAutoGroup` start nothing while pending.
- S4: live special migration keeps card answers (with provenance) and follow updates, does
  not retract open question cards, and lists them in `open_cards`; the stopped special
  filtering test (~`app-restart-queue.test.js:318`) still passes unchanged.
- S5/S6: after a live restart, a project lead with schedules runs its next scheduled item
  through the real delivery queue (not hand-set fields), and no follow update is sent to the
  held lead.
- S7: browser spec: the popup shows Restart for a running assistant, the confirm step, the
  pending state and a refusal message.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Detailed restart progress in the chat popup (waiting-for-slot text, recovery link polish) | Restart works with "Restarting…" and errors shown | planning | Mirror Agents' restart panel states in `assistant-popup.js` |
| 2 | Let a live restart take over a pending project-lead follow recovery | First part refuses it with a clear message pointing to Resume chat | planning | Needs both durable operations to hand off; see `project-follow-recovery.js` `assertRecoveryPreconditions` |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-12-18
**Input:** PLAN.md Spec at commit following b87ff34 (this reservation commit)
**State:** reserved
**Changed since:** n/a (first round, whole Spec)
**Lanes:** intent (claude preferred), mechanics (other family); cross-family: pending

| # | Lens | Finding | Severity | Verdict | Notes |
|---|------|---------|----------|---------|-------|

