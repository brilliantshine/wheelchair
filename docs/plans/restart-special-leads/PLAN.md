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
| D7 | D3 reopen condition triggered: native special leads need machine changes (R1-5). Kept the live-restart route; the machine changes stay inside the special profile (S9) | Machine work is small and confined; the hub route still gives the durable handoff | review-round-1 |
| D8 | Supersedes D4: both special restarts, live and stopped, keep open question/needs cards and queued card answers and list open cards in the restart context; silent and follow-recovery paths unchanged | One rule for both buttons; answers survive a failed live restart (R1-2, R1-7) | review-round-1 |
| D9 | Supersedes D5: a special live restart is refused only while a follow recovery is pending or active; after the confirmed stop the old lead's follow updates and runs are settled by exact receipt, else released as not confirmed | A lead stuck mid-update must be restartable (R1-1, R1-6) | review-round-1 |
| D10 | The restart context carries the recent conversation, open cards and the last request flagged as possibly already acted on | The new lead must pick up where the old one left off (R1-8) | review-round-1 |
| D11 | Pre-upgrade native owners are not restartable live (Deferred 3) | Costs one ordinary restart after updating | defaulted |

## Spec

Two kinds of lead are "special" (`viewer/app/assistant.js:7`): the personal assistant
(`thread.assistant`, machine `hub`, project `null`) and a project lead (`thread.project_lead`).
Today a running special lead cannot be restarted. This change lets Collin restart one while it
runs, using the live-restart operation normal threads use (D3), for leads on the native
runtime (Collin's machine has `native_runtime.special: true`) and terminal (tmux) leads. Every
new hub rule is gated on `special(thread)`. A normal thread's live restart is unchanged; the
stopped special restart (`threads.restartLead`) changes only as S5 and S6 say.

### S1. Admission (`viewer/app/live-restart.js`)
- Remove the special refusals in `canAcceptHeldInput` (~:88), `isEligibleLead` (~:132),
  `canResumeOutgoingDelivery` (~:1126) and `startOrReplay` (~:1868). Replace with a special
  profile:
  - **Assistant:** the assistant setting is on. No project: skip `projectAdmission`,
    `isRemovingProject` and disconnect checks; `withProjectDispatch` calls just run the work.
  - **Project lead:** the existing project checks plus `project-lead.js` eligibility
    (generation current, project leads on, not disconnected or being removed; ~:72).
  - **Both:** refuse with 409 only while a project-lead follow recovery is pending or active
    (`project-follow-recovery.js`), message "A thread-update recovery is in progress; use
    Resume chat or wait for it". An uncertain or in-flight follow update does not block a
    restart (S4 settles it). Also refuse while `thread.stop_pending` or `thread._queued_start`
    is set, and under every existing refusal (already pending, succession, account switch,
    archived, handed off, launch evidence).
  - A special thread needs no `thread.worktree`; other launch-evidence checks stay.
- For a native lead `checkNativeSource` (~:1165) is unchanged; it passes once the machine
  lists special leads (S9).
- `restart_eligible` on the Agents payload (`viewer/app/agents.js:96`, polling facts) follows
  `isEligibleLead`.

### S2. Special eligibility at every settings boundary
- One pure check `specialRefusal(thread, settingsValue, …)` returns an error or null:
  assistant: setting not `on` → "The assistant is off"; project lead: the `project-lead.js`
  eligibility error.
- `checkPermanentEligibility` calls it (covering the first stop and its `beforeDispatch`,
  launch preparation, `tryAdoptWithReceipt` and `reconcileInFlightAttempt`). Each commit that
  already reads a settings snapshot also runs it against that snapshot: the stop-dispatch
  `beforeCommit` in `stopStep`, the launch-dispatch `shouldCommit`, the adoption
  `shouldCommit` (~:644), the pooled replay admission (~:919) and `reconcileInFlightAttempt`
  (~:1539). `canResumeOutgoingDelivery` uses it too (refusal keeps the queue via
  `retain_queue`).
- A refusal takes the existing outcome for its phase: before the stop, the attempt fails and
  the old lead carries on; after the stop and before dispatch, `failUnlaunchedReplacement`;
  after dispatch, `retiring` (the replacement is retired, never adopted).

### S3. Input during the swap
- `routes.js` message handler: a special thread with a pending live restart queues the
  message to `liveRestart.heldQueueTarget` and starts nothing. This check comes before the
  project-lead "no live lead → `projectLead.message`" branch and the assistant's 409 "no live
  lead".
- `project-lead.js` `message`, `startQueued`, `recover`, `startLead`, `requestAutoGroup` and
  `consolidateQueues` callers return without starting, keeping the queue, while
  `liveRestart.isPending(thread)`. `requestAutoGroup` reports a skipped request.
- Card presses during the swap follow live restart's existing rules for presses that need a
  live lead.

### S4. The old project lead's follow updates and scheduled runs
Runs in `advanceAttemptLocked`'s stop-confirmed step (stop reply `stopped`/`absent`), before
`op.phase = 'stopped'` is saved, and before `sweepAndReserveReplacement` →
`migrateWithUnresolvedPreserved` (otherwise submitted follow entries stay pinned to the stopped
lead and count as uncertain, `project-follow-recovery.js:42-50`, blocking delivery,
schedules and `projectLead.message`). For a project lead, after the exact stop is confirmed:
1. Each `follow_update` entry with a `submit_id` on the old lead's queue is reconciled by its
   exact machine receipt (`project-follow-delivery.reconcileEntry`): `consumed` →
   `applyConsumed` (facts delivered, run `sending` → `running`); `no_effect` →
   `clearNoEffect` (facts pending again, the `sending` run removed, re-reserved for the
   replacement).
2. Every entry still unresolved (reserved, queued, buffered, possible_dispatch, uncertain, in
   flight, or lookup failed) goes through `releaseUncertainForReplacement(thread, old,
   entry.submit_id, now)` (`project-follow-delivery.js:1130`): detached, facts recorded as
   detached, its scheduled run settled `unconfirmed` (shown as not confirmed and not
   repeated).
3. A `running` scheduled run whose session is the old lead is settled once as `interrupted`
   (`project-schedule.settleInPlace`).
4. `follow_update` entries with no `submit_id` never reached the lead and migrate (S5).
- Repeating the step after a crash is harmless: settled entries have left the queue.

### S5. Queue migration and cards, live and stopped
- For special threads, `filterLeadQueueItems` / `endedLeadQueueItems` (`threads.js` ~:467),
  in both the live migration and the stopped `threads.restartLead`: keep `source: 'card'`
  entries with `attachCardDecisionProvenance`; keep `follow_update` entries without
  `submit_id`; drop old context, initialize, follow-through, planning notices and
  `auto_group` entries as today.
- Remove the special retraction of open question/needs cards in `restartLead`
  (`threads.js:756-760`), so no special restart retracts them.
- The silent project-lead wake and `followUpdateRecovery` keep their current behaviour.

### S6. Special restart context
`restartContextState`'s special branch (`threads.js` ~:378-415), for live and stopped
ordinary special restarts (not the silent wake), adds:
- `open_cards`: id, kind, title or question and option labels of each unanswered,
  unretracted, unreplaced, non-system question/needs card.
- `recent_conversation`: the last 10 items Collin sees in that conversation (his messages,
  card presses, the lead's replies), each cut to 1,000 characters, hidden and private items
  left out, built by the same code that produces the conversation's `recent` history.
- `last_request`: the latest user or card message that reached the old lead, with
  `may_already_be_acted_on: true` unless a lead reply after it ended that turn; messages with
  a `submit_id` and no receipt are listed as `unacknowledged_messages`, as for normal threads.
- Protocol: `protocol/app/assistant.md` (restart paragraph, :8) and
  `protocol/app/project-lead.md` (restart paragraph): on `[wc:context restart]`, read
  `recent_conversation`, `open_cards` and `last_request`; say in one line that it restarted;
  handle queued messages first; never repeat an action flagged `may_already_be_acted_on`
  without checking whether it happened, asking if unclear. The project lead keeps its memory
  sentence.

### S7. Adoption (`live-restart.js`)
- The final role-layer rebuild in the launch-dispatch commit (`settingsStore.roleLayers`,
  ~:1557) passes the options a special start uses (`projectLead`, `assistant`, no
  `verification`), matching `preparePlacement` (`sessions.js` ~:864).
- Add `follow_update_protocol` and `project_lead_consultation` to `SAFE_RECEIPT_FIELDS`
  (~:21); for project leads `applySafeAdoption` applies the project-lead capabilities as an
  ordinary project-lead start does (export the helper from `sessions.js`). Without this,
  scheduled runs stop with "Restart the project lead to run scheduled work".
- After adoption and delivery, wake follow delivery for project leads
  (`project-follow-delivery.schedule`). `project-lead.recordStart` stays.

### S8. Follow delivery and schedules during the hold
- Nothing is submitted to a lead with `restart_hold` (already refused by
  `sessions.js:1570, :1631`) or to the reserved replacement before adoption; delivery resumes
  at adoption (S7). Schedule rows keep their existing texts.
- Follows and delegations (`thread._project_delegations`) are thread records; the swap does
  not change them.

### S9. Machine: native special leads (`machine/lib/native/`)
- **Source admission, `selection.js discovery()` (~:238).** Look up the owner's matched
  session first, then: an **assistant** session (`session.assistant`, `nativePilotSpecial`,
  no project enrolment) or a **project lead** session (`session.project_lead`, not a helper,
  `project = owner.restartProject || session.native_project`, enrolled and equal to
  `session.native_project`) is rechecked with `select(...)` with its special input and
  `restartAttempt: true`, which must give `'assistant'` or `'project-lead'`; push
  `{name, instance}`. Other conditions (ready, not stopped, not initial-pending,
  `owners.matches`) stay. Ordinary leads unchanged.
- **Replacement launch, `select()` (~:173).** In the special branch, `restartAttempt` refuses
  only when there is no matching special source: a native role-`lead` session on the same
  thread that `owners.matches`, of the same kind, and for a project lead on the same project.
  `nativePilotSpecial` and the read-only-tools refusal stay.
- **`changedProject()` (~:24).** For an assistant input, report a change only if a native lead
  on the thread is not an assistant session (assistant sessions have no project, so today
  every assistant restart reads as a project change).
- **`lead.js start()` (~:216).** Set `restartProject` for project-lead launches too, add
  `restartSpecial: 'assistant' | 'project-lead'` to the config and persist it on the owner
  handle (`runner.js` launch handle). Discovery uses `owner.restartSpecial`.
- **Hub request:** unchanged; `buildStartBody` already sends `restart_attempt`, the special
  flags with project fields and `required_native_protocol: 1`. Stop, inspect and retire use
  the existing restart actions.
- **tmux special leads** use the existing non-native stop and launch paths.

### S10. Chat popup (`viewer/pages/assistant-popup.js`)
- While the assistant or project lead is running and eligible, the popup offers **Restart**
  with a confirm step like the Agents screen's. It posts `POST <thread>/restart` with
  `expected_lead` (the current lead's name) and a fresh `attempt_id`, reused on retry after a
  lost reply.
- While pending it shows "Restarting…", and typed messages queue ("Message will queue until
  the new lead is ready"). A refusal or failure shows its message in the popup.
- The hub exposes to the popup the same public fields Agents uses (`restart_eligible`,
  `restart`), since `routes.js clean()` strips `_live_restart`.
- The existing stopped-lead Restart stays.

### S11. Agents screen (`viewer/pages/agents.js`)
No new UI: the existing live **Restart lead** button, confirm and progress panel appear for
special leads once S1 makes them eligible. Rows keep showing the thread title.

### S12. User guide
`docs/guide/agents-and-models.md` ("How do I restart a live lead?", :13): a running assistant
or project lead can be restarted from Agents or from Restart in the chat popup; remove them
from the list of leads that cannot be. Update its `Source:` line and the matching entry in
`docs/guide/README.md`.

### Non-goals
- No change to normal threads' live restart or the project lead's thread page (D2).
- No automatic restart.
- No live restart that takes over a pending follow recovery.

### Validation
Targeted commands (the whole-suite full run is the pusher's):

```bash
npm --prefix viewer test -- test/app-live-restart.test.js
npm --prefix viewer test -- test/app-restart-queue.test.js
npm --prefix viewer test -- test/app-native-special.test.js
npm --prefix viewer test -- test/assistant.test.js
npm --prefix viewer test -- test/project-lead.test.js
npm --prefix viewer test -- test/app-follow-up-recovery.test.js
npm --prefix viewer test -- test/app-agents.test.js
bash machine/test/run.sh machine/test/native-providers.test.js machine/test/native-runner.test.js
npm --prefix viewer run test:browser -- app-views.spec.js
```

New or extended tests must show:
- S1: a live assistant and a live project lead are eligible and restart end to end;
  refusals for follow recovery pending/active, `stop_pending`, `_queued_start`, assistant off;
  a project lead with an uncertain follow update is eligible; normal-thread admission
  unchanged.
- S2: switching the assistant off, or retiring the project lead's generation, at stop
  dispatch, launch dispatch and adoption fails or retires the attempt and never adopts.
- S3: a message to each kind during the swap is queued and delivered to the replacement;
  `message`, `startQueued`, `recover` and `requestAutoGroup` start nothing while pending.
- S4: after the confirmed stop, a consumed entry is marked delivered, a no_effect entry is
  redelivered to the replacement, an unresolved entry is detached with its run `unconfirmed`,
  a running run is settled `interrupted` once; no `follow_update` with a `submit_id` remains
  on the stopped lead and `hasUncertainFollowUpdate` is false afterwards.
- S5: live and stopped special restarts keep card answers (with provenance) and open cards;
  the stopped special filtering test (`app-restart-queue.test.js` ~:318) is changed to
  assert this; context, initialize, follow-through and auto_group entries are still dropped;
  silent and follow-recovery paths unchanged.
- S6: the context carries `open_cards`, bounded `recent_conversation` and
  `last_request.may_already_be_acted_on`.
- S7: after a live restart a project lead with a schedule runs its next scheduled item through
  the real delivery queue (not hand-set fields), with project-lead role layers.
- S8: no follow update is submitted to the held lead.
- S9 (machine): `discovery()` lists a ready native assistant and project lead and no helper,
  unenrolled project or stopped owner; `select()` allows a special restart only with a
  matching special source and refuses a kind or project mismatch; `changedProject` passes an
  assistant restart and refuses one onto a non-assistant lead; the owner persists
  `restartSpecial`.
- S9 (hub, `app-native-special.test.js`): a native assistant restart sends
  `required_native_protocol: 1` and `assistant: true` with `restart_attempt` and is adopted;
  a tmux special lead restarts with no native fields.
- S10: browser spec: popup Restart for a running assistant, confirm step, pending state,
  refusal message.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Detailed restart progress in the chat popup (waiting-for-slot text, recovery link polish) | Restart works with "Restarting…" and errors shown | planning | Mirror Agents' restart panel states in `assistant-popup.js` |
| 2 | Let a live restart take over a pending project-lead follow recovery | First part refuses it with a clear message pointing to Resume chat | planning | Needs both durable operations to hand off; see `project-follow-recovery.js` `assertRecoveryPreconditions` |
| 3 | Live restart for native special leads launched before the upgrade (no `restartSpecial` on the owner) | Costs one ordinary restart after upgrading; every later launch carries the marker | review-round-1 | Fall back to the session record's `assistant`/`project_lead` flags in `discovery()`; `owners.matches` still binds identity |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A follow dispatch already in flight when the stop is confirmed can be released as `unconfirmed` even if the machine refused it | Needs a sub-second race after `restart_hold`; outcome is one update reported as not confirmed | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | A scheduled run cut off by a live restart shows exactly one stopped/not-confirmed outcome and is not sent again | 1 |

## Review Rounds

### Round 1 — 2026-12-18
**Input:** PLAN.md Spec at 2a9efb176
**Outcome:** unclean (all 11 resolved in the revised Spec)
**Changed since:** n/a (first round, whole Spec)
**Lanes:** intent (claude), mechanics (gpt); cross-family: yes

| # | Lens | Finding | Severity | Verdict | Notes |
|---|------|---------|----------|---------|-------|
| R1-1 | intent | S1 refuses restart whenever a follow update is "uncertain", which includes an update submitted to a running turn (`project-follow-recovery.js:42-50`), so a lead stuck mid-update gets no Restart and no Resume chat | major | upheld | Allow restart with an in-flight follow update; after the exact stop is confirmed, settle the old lead's follow updates with `project-follow-delivery.releaseUncertainForReplacement` (`:1130`), as follow recovery does. Refuse only while a follow recovery is pending or active |
| R1-2 | intent | Live and stopped special restarts treat cards differently | minor | upheld | Unified with R1-5: both special restarts keep cards and card answers |
| R1-3 | intent | S6's new schedule-row text not covered by D6 or Validation | minor | upheld | Cut the new text |
| R1-4 | intent | S8 names Agents rows wrongly (rows show `thread.title`) | minor | upheld | Reword S8 |
| R1-5 | mechanics | Native special leads cannot be restarted: machine discovery lists only ordinary lead profiles and selection refuses restart attempts for special profiles (`machine/lib/native/selection.js:173, :238`; `live-restart.js:1165`). Collin's machine runs special leads natively (`native_runtime.special: true`) | blocking | upheld | Needs machine changes for source admission and replacement launch, including the assistant (no project) |
| R1-6 | mechanics | Reserved/queued/buffered follow updates and schedule `sending` runs have no settlement rule across a restart (`project-schedule.js:62`, `project-follow-delivery.js:1196`) | major | upheld | Same settlement as R1-1 for every follow update on the stopped lead that may have reached it; unsent ones migrate |
| R1-7 | mechanics | Card answers preserved only on success; after a failed live restart the stopped Restart drops them (`threads.js:467`) | major | upheld | Stopped special restart also keeps card answers and open cards (unifies R1-2) |
| R1-8 | mechanics | Replacement gets no context about what Collin last asked (`threads.js:390, :415`; `protocol/app/assistant.md:8`) | major | upheld | Special restart context carries recent conversation and flags the last request as possibly already acted on |
| R1-9 | mechanics | Settings rechecks at launch/adoption/pooled replay omit special enable flags and generation (`live-restart.js:919, :644, :1539`) | major | upheld | Apply the special eligibility check at every existing settings recheck boundary |
| R1-10 | mechanics | Adoption rebuild of the role layer uses ordinary-lead options (`live-restart.js:1557`, `sessions.js:864`) | minor | upheld | Use the special start's role-layer options |
| R1-11 | mechanics | User guide says special conversations cannot show Restart lead (`docs/guide/agents-and-models.md:13`) | minor | upheld | Update the guide and index per CONTRIBUTING.md |

### Round 2 — 2026-12-18
**Input:** PLAN.md Spec at the commit that adds this reservation
**State:** reserved
**Changed since Round 1:** Spec rewritten to fix R1-1..R1-11: S1 refusal narrowed to follow recovery; new S2 settings rechecks; S4 follow/schedule settlement at stop confirmation; S5 both special restarts keep cards and card answers (stopped path changed); S6 restart context (recent conversation, open cards, last request) and protocol edits; S7 role layers and receipt fields; S8 cut new schedule text; new S9 machine changes for native special leads; S11 wording; new S12 guide. Decisions D7-D11; Deferred 3; Accepted Risk; Check Once Built C1. Diff: `git diff 2a9efb176 HEAD -- docs/plans/restart-special-leads/PLAN.md`.
**Lanes:** intent (claude), mechanics (other family)

| # | Lens | Finding | Severity | Verdict | Notes |
|---|------|---------|----------|---------|-------|
