---
slug: restart-special-leads
status: done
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
| D12 | Supersedes D10: the special restart context reuses normal threads' `cards`, `recent_messages` and unacknowledged-message fields instead of new names; the lead's own replies are not included | Same information, one set of names, built synchronously so the delivered context keeps it (R2-1, R2-6) | review-round-2 |
| D13 | Split off the restart context (former S6: recent messages, open cards and the may-already-be-done warning for the new lead) into its own follow-up thread; the special restart context stays as today. IDEA's What good looks like reworded and the item added to Not doing. Split card 62d8b5f8-2704-45c6-804a-b565d0d2a05a, round 3. Supersedes D10, D12 and D8's restart-context clause (open cards are kept, not listed in the context) | Collin picked Split it off; that part drew upheld major findings in rounds 1-3 | idea-change |

## Spec

Two kinds of lead are "special" (`viewer/app/assistant.js:7`): the personal assistant
(`thread.assistant`, machine `hub`, project `null`) and a project lead (`thread.project_lead`).
Today a running special lead cannot be restarted. This change lets Collin restart one while it
runs, using the live-restart operation normal threads use (D3), for leads on the native
runtime (Collin's machine has `native_runtime.special: true`) and terminal (tmux) leads. Every
new hub rule is gated on `special(thread)`. A normal thread's live restart is unchanged; the
stopped special restart (`threads.restartLead`) changes only as S5 says.

```mermaid
flowchart TD
  A[Collin presses Restart<br/>popup or Agents] --> B{Admission S1/S2<br/>assistant on / project lead eligible<br/>no follow recovery running}
  B -- refused --> R[409 with a plain message]
  B -- accepted --> H[Hold input S3<br/>messages queue for the new lead]
  H --> S[Stop old lead, confirm exact stop<br/>native: machine lists special leads S9]
  S --> F[Project lead: settle follow updates<br/>and scheduled runs by receipt S4]
  F --> M[Move queue; keep card answers<br/>and open cards S5]
  M --> L[Launch replacement<br/>special role layers S7]
  L --> P{Still eligible? S2}
  P -- no --> X[Retire replacement]
  P -- yes --> D[Adopt; copy project-lead capabilities;<br/>deliver queue; wake follow delivery S7/S8]
```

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
  lists special leads (S9). When it refuses a special lead, the message says: "This lead can't
  be restarted right now. If it was started before the last update, turning the assistant
  (or project leads) off and on in Settings once fixes that." (Deferred 3.)
- `restart_eligible` on the Agents payload and the popup data follows `isEligibleLead`. The
  settings and follow-recovery parts are computed when the response is built, not taken from
  cached polling facts (`viewer/app/polling.js:31`, `agents.js:91`).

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
  message to `liveRestart.heldQueueTarget`, starts nothing and returns the saved message
  receipt. This check comes before the follow-recovery `recoveryHold` branch (~:1584), the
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
3. A follow turn the old lead already accepted (its queue entry gone, a follow completion
   hold in place, `project-follow-delivery.js` ~:764, :830) is settled by its exact receipt:
   a finished turn keeps its completed outcome, otherwise its run is settled `interrupted`.
   Its completion hold is then released, so delivery to the replacement is not blocked. A
   completion callback arriving later for that turn changes nothing.
4. A `running` scheduled run whose session is the old lead and that step 3 did not settle is
   settled once as `interrupted`.
- Every schedule settlement in this step goes through the existing authorized write
  (`getFollowModule().authorizeFollowWrite`, as `releaseUncertainForReplacement` does), so
  the store does not restore the old values (`state.js` ~:525).
5. `follow_update` entries with no `submit_id` never reached the lead and migrate (S5).
- Repeating the step after a crash is harmless: settled entries have left the queue.

### S5. Queue migration and cards, live and stopped
- For special threads, `filterLeadQueueItems` / `endedLeadQueueItems` (`threads.js` ~:467)
  apply one rule in every caller (live migration, the stopped `threads.restartLead`, and the
  later settled-queue sweep when an entry pinned to the old lead gets its receipt after
  adoption, `lead-input.js` ~:985, `sessions.js` ~:5109): keep `source: 'card'`
  entries with `attachCardDecisionProvenance`; keep `follow_update` entries without
  `submit_id`; drop old context, initialize, follow-through, planning notices and
  `auto_group` entries as today.
- Remove the special retraction of open question/needs cards in `restartLead`
  (`threads.js:756-760`), so no special restart retracts them.
- The silent project-lead wake and `followUpdateRecovery` keep their current behaviour except
  that card answers are kept under the same rule (no special path drops a recorded answer);
  neither retracts cards, as today.

### S6. Restart context (split off)
The special restart context stays as today (thread, title, kind). Giving the new lead Collin's
recent messages, open cards and a "may already be done" warning moved to its own thread (D13).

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
npm --prefix viewer test -- test/app-durable-lead-delivery.test.js
bash machine/test/run.sh machine/test/native-providers.test.js machine/test/native-runner.test.js
npm --prefix viewer run test:browser -- app-views.spec.js app-send-now.spec.js app-assistant-popup.spec.js app-project-lead.spec.js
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
  a running run is settled `interrupted` once; an already accepted follow turn is settled by
  its receipt and its completion hold released, and the replacement then receives the next
  follow update; a schedule settled here is still settled after save; no `follow_update` with a `submit_id` remains
  on the stopped lead and `hasUncertainFollowUpdate` is false afterwards.
- S5: live and stopped special restarts keep card answers (with provenance) and open cards;
  the stopped special filtering test (`app-restart-queue.test.js` ~:318) is changed to
  assert this; context, initialize, follow-through and auto_group entries are still dropped;
  silent and follow-recovery paths keep card answers and otherwise behave as today: the
  silent-wake fixture (`project-lead.test.js` ~:3701) gains a queued card answer that reaches
  the replacement with provenance while `silent_wake` stays set.
- S5: a card answer pinned to the old lead whose receipt reaches final `unsent` after adoption
  (including a `no_effect` lookup that is then finalized) reaches the replacement once the old
  reservation is cleared; one whose receipt shows the old lead
  consumed it is not delivered again.
- S3: a message sent while a project lead has an uncertain follow update and a pending live
  restart is queued to the held target and returns its receipt.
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
| 3 | Live restart for native special leads launched before the upgrade (no `restartSpecial` on the owner) | Costs one off-and-on of the setting after upgrading (the refusal says so, S1); every later launch carries the marker | review-round-1 | Fall back to the session record's `assistant`/`project_lead` flags in `discovery()`; `owners.matches` still binds identity |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A follow dispatch already in flight when the stop is confirmed can be released as `unconfirmed` even if the machine refused it | Needs a sub-second race after `restart_hold`; outcome is one update reported as not confirmed | review-round-1 |
| After merging main: a native receipt lookup that sees an ID as absent while the old runner is live, then sees the runner stopped after it accepted that ID, returns `unsent`, so a card answer could be delivered twice | Needs the runner to accept and stop inside one lookup window; the absent-on-stopped rule comes from main (#400) | lead-check |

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
**Input:** PLAN.md Spec at 0a75c81c0
**Outcome:** unclean (all 9 resolved in the Spec)
**Changed since Round 1:** Spec rewritten to fix R1-1..R1-11: S1 refusal narrowed to follow recovery; new S2 settings rechecks; S4 follow/schedule settlement at stop confirmation; S5 both special restarts keep cards and card answers (stopped path changed); S6 restart context (recent conversation, open cards, last request) and protocol edits; S7 role layers and receipt fields; S8 cut new schedule text; new S9 machine changes for native special leads; S11 wording; new S12 guide. Decisions D7-D11; Deferred 3; Accepted Risk; Check Once Built C1. Diff: `git diff 2a9efb176 HEAD -- docs/plans/restart-special-leads/PLAN.md`.
**Lanes:** intent (claude), mechanics (gpt); cross-family: yes

| # | Lens | Finding | Severity | Verdict | Notes |
|---|------|---------|----------|---------|-------|
| R2-1 | intent | S6 invents new context fields where normal threads' `cards`, `recent_messages` and unacknowledged fields already exist (`threads.js` `restartContextState`) | minor | upheld | D12: reuse them |
| R2-2 | intent | Pre-upgrade native leads show Restart then fail with a generic refusal; "one ordinary restart" is not reachable | minor | upheld | S1 refusal names the off/on step; Deferred 3 reworded |
| R2-3 | mechanics | `recoveryHold` branch (`routes.js:1584`) runs before the held-input branch, so a message can reach `projectLead.message` and be dropped | major | upheld | S3 ordering and receipt |
| R2-4 | mechanics | An already accepted follow turn's completion hold survives the stop and blocks delivery to the replacement (`project-follow-delivery.js` ~:764, :830) | major | upheld | S4 step 3 |
| R2-5 | mechanics | Direct `settleInPlace` can be undone at save without `authorizeFollowWrite` (`state.js` ~:525) | major | upheld | S4 authorized write |
| R2-6 | mechanics | Late receipt settlement sweep (`lead-input.js` ~:985) drops card answers if the keep rule is a restart-only mode | major | upheld | S5: one rule in every caller |
| R2-7 | mechanics | Context is regenerated synchronously before delivery (`sessions.js` ~:1474, :2575), so async history gathered earlier is lost | major | upheld | D12 makes it synchronous; S6 test asserts the submitted context |
| R2-8 | mechanics | Agents eligibility uses cached facts without current settings/recovery state (`polling.js:31`) | minor | upheld | S1: compute dynamic parts at response time |
| R2-9 | mechanics | Validation omits checks mapped to the protocol edits (`test-map.json`) | minor | upheld | Added to Validation |

### Round 3 — 2026-12-18
**Input:** PLAN.md Spec at 46a983145
**Outcome:** unclean
**Changed since Round 2:** S1 refusal message for pre-upgrade native leads and response-time eligibility; S3 held-input ordering before `recoveryHold` with receipt; S4 new step 3 (accepted follow turn settled, completion hold released) and authorized schedule writes; S5 one card rule in every caller including the late-receipt sweep; S6 rewritten to reuse normal-thread context fields (D12); Validation additions; Deferred 3 wording. Diff: `git diff 0a75c81c0 HEAD -- docs/plans/restart-special-leads/PLAN.md`.
**Lanes:** intent (claude), mechanics (gpt); cross-family: yes

| # | Lens | Finding | Severity | Verdict | Notes |
|---|------|---------|----------|---------|-------|
| R3-1 | intent | S6/D12 lose R1-8's warning: a request the stuck lead already accepted has left the queue, so `may_have_reached_outgoing_lead` is never set for it (`threads.js` `restartContextState`, `lead-input.js` `hasUnsettledCompletionHold`) | major | upheld | Split off (D13) |
| R3-2 | mechanics | Same as R3-1: accepted, interrupted request arrives in `recent_messages` without a warning after receipt settlement (`lead-input.js:645`, `sessions.js:1474`) | major | upheld | Split off (D13) |
| R3-3 | mechanics | "Keep card answers in every caller" conflicts with preserving silent wakes | minor | upheld | S5: silent wake also keeps card answers |
| R3-4 | mechanics | Late-receipt test must use an unsent receipt, not a consumed one | minor | upheld | S5 validation reworded |
| R3-5 | intent | S1 pre-upgrade message given for every native source refusal; off/on stops all project leads | minor | upheld | S1 message hedged ("If it was started before the last update…") |
| R3-6 | mechanics | Same as R3-5 | minor | upheld | As R3-5 |
| R3-7 | mechanics | Validation omits durable-delivery and browser checks for the changed message route | minor | upheld | Added |

**Review decision (round 3), settled by D13:** the restart context (S6) drew upheld major findings in rounds 1, 2 and 3 (R1-8, R2-7, R3-1), and no other part drew any in round 3, so a split offer is due: "Split it off" (S6 and its protocol edits move to a follow-up thread; the stopped special restart's context stays as today) or "Keep it here" (fix R3-1 by recording, at the confirmed stop, any user or card message the old lead had accepted but not finished and flagging it in `unacknowledged_messages` / `may_have_reached_outgoing_lead`). Card: 62d8b5f8-2704-45c6-804a-b565d0d2a05a, answered Split it off.

**Stub handoff (round 3 split):** title "Tell a restarted assistant or project lead what you last said", depends on this thread, group Assistant & project leads; summary as saved on the split card. Stub card: 09cbe9f7-e5fc-4876-8a50-f9346b551e72 (handoff complete)

### Round 4 — 2026-12-18
**Input:** PLAN.md Spec at 15a75a88d
**Outcome:** clean (4 minor, all resolved)
**Changed since Round 3:** S6 removed (split off, D13; restart context stays as today) and its validation lines and protocol commands dropped; S1 native refusal message hedged; S5 silent wake keeps card answers too; S5 late-receipt test uses an unsent receipt; Validation adds durable-delivery and browser specs; IDEA What good looks like / Not doing updated. Diff: `git diff 46a983145 HEAD -- docs/plans/restart-special-leads/`.
**Lanes:** intent (claude), mechanics (gpt); cross-family: yes

| # | Lens | Finding | Severity | Verdict | Notes |
|---|------|---------|----------|---------|-------|
| R4-1 | intent | S5 validation still says silent path unchanged | minor | upheld | Reworded |
| R4-2 | intent | D13 does not supersede D8/D10/D12 context clauses | minor | upheld | Supersedes note added to D13 |
| R4-3 | mechanics | Silent-wake fixture has an empty queue, cannot catch a dropped answer | minor | upheld | Fixture gains a queued card answer |
| R4-4 | mechanics | Late-receipt test must reach final `unsent` | minor | upheld | Reworded |

## Implementation Tasks

| ID | Objective | Ownership | Lane | Validation | Status | Session |
|----|-----------|-----------|------|------------|--------|---------|
| T1 | tricky — Enable native restart for special leads | S9 machine. Own machine/lib/native and native machine test files. | Heavy GPT (gpt-6.2-sol) | `bash machine/test/run.sh machine/test/native-providers.test.js machine/test/native-runner.test.js` | done | `wc-cacb815bbfc5-worker-11` |
| T2 | tricky — Admit assistant and project lead restarts | S1–S2 and S9 hub transport. Own viewer/app/live-restart.js for this lane, project-lead eligibility helper only, Agents/polling eligibility and admission tests. | Heavy GPT (gpt-6.2-sol) | `npm --prefix viewer test -- test/app-live-restart.test.js test/app-native-special.test.js test/app-agents.test.js` | done | `wc-cacb815bbfc5-worker-10` |
| T3 | tricky — Settle project lead work after confirmed stop | S4 and C1. Own the stop-confirmed settlement in live-restart.js and project-follow-delivery.js plus app-live-restart and app-project-schedule-e2e tests. | Standard GPT (gpt-6.1-terra, xhigh) | `npm --prefix viewer test -- test/app-live-restart.test.js test/app-project-schedule-e2e.test.js test/app-follow-up-recovery.test.js` | done | `wc-cacb815bbfc5-worker-14` |
| T4 | tricky — Restore scheduled delivery after adoption | S7–S8 only. Own live-restart.js receipt fields, adoption and dispatch role-layer options, sessions.js capability export, and project schedule/follow delivery tests. T3 owns the confirmed-stop step and separate fixtures. | Standard GPT (gpt-6.1-terra, xhigh) | `npm --prefix viewer test -- test/app-project-schedule-delivery.test.js test/app-project-follow-delivery.test.js test/app-live-restart.test.js` | done | `wc-cacb815bbfc5-worker-18` |
| T5 | Add Restart to the chat popup and guide | S10–S12. Own viewer/app/routes.js restart endpoints and guard, viewer/pages/assistant-popup.js, assistant route and browser tests, and the guide. | Heavy GPT (gpt-6.2-sol) | `npm --prefix viewer test -- test/assistant.test.js test/app-agents.test.js && npm --prefix viewer run test:browser -- app-assistant-popup.spec.js` | done | `wc-cacb815bbfc5-worker-19` |
| T6 | tricky — Preserve card answers and open cards on restart | S5 shared queue filtering, stopped restart and silent wake. Own threads.js and lead-input.js plus stopped/silent/recovery tests. Coordinate on sessions.js if required. Live migration checks run in T7. | Standard GPT (gpt-6.1-terra) | `npm --prefix viewer test -- test/app-restart-queue.test.js test/project-lead.test.js test/app-follow-up-recovery.test.js test/app-durable-lead-delivery.test.js` | done | `wc-cacb815bbfc5-worker-9` |
| T7 | tricky — Hold special lead messages and test card migration | S3 and live/late S5 checks. Own the POST messages handler in routes.js, project-lead.js start guards, app-restart-routing and app-durable-lead-delivery tests. | Heavy GPT (gpt-6.2-sol) | `npm --prefix viewer test -- test/app-restart-routing.test.js test/app-durable-lead-delivery.test.js test/app-restart-queue.test.js test/project-lead.test.js` | done | `wc-cacb815bbfc5-worker-20` |
| R1 | Separate live restart controls from stopped recovery banner | Verification 1 browser regression. Own popup markup and CSS, preserving existing popup and project-lead browser assertions. | Standard GPT (gpt-6.1-terra) | `npm --prefix viewer run test:browser -- app-project-lead.spec.js --grep 'recovery start error shows'` plus popup regressions | done | `wc-cacb815bbfc5-worker-21` |
| R2 | tricky — Settle a late native refusal and migrate its card answer once | Verification 2, S5. Own the native lead input receipt contract and the targeted native receipt and durable card-delivery regressions. | Heavy GPT (gpt-6.2-sol) | `bash machine/test/run.sh machine/test/native-providers.test.js machine/test/native-runner.test.js` and `npm --prefix viewer test -- test/app-durable-lead-delivery.test.js test/app-native-special.test.js` | done | `wc-cacb815bbfc5-worker-22` |

## Log

- 2026-12-18 — Build started from the approved Spec. C1 belongs to T3 and will also be checked on the integrated build.

- 2026-12-18 — Worker startup blocked by an unregistered clean checkout on `wc-cacb815bbfc5-w1`. Normal cleanup and worker replacement both refused. Asked the lead to clear the orphan before retrying.

- 2026-12-18 — Orphan checkout cleared and hub Codex mode switched to Sandboxed. Started T1 on its fourth startup attempt. Used the CLI to select Standard because the worker-start tool defaults to the top tier.

- 2026-12-18 — Started T2. T5 can run alongside T1/T2 because they leave the popup route and browser files alone. T3 follows both T2 and T5 to keep route ownership sequential.

- 2026-12-18 — Started T5. The initial machine baseline passed 102 of 103 tests with one bwrap-dependent skip. All 328 viewer Node baseline tests passed. These runs precede the implementation.

- 2026-12-18 — C1 uses the existing end-to-end schedule fixture to submit a real due item before restarting. T4 can use the same fixture for the next distinct scheduled item after adoption.

- 2026-12-18 — Initial T1, T2 and T5 returned blocked after their sandboxed test wrappers failed. Their reports are partial. Stopped those workers and kept the checkouts for reference. The trusted baseline passed 448 browser tests with 30 skips. Retry briefs will separate implementation from trusted test execution so the wrapper failure cannot obscure code failures.

- 2026-12-18 — Retried T1 with a narrowed brief and xhigh effort. The trusted rerun at its partial candidate passed 103 tests with one bwrap skip. The retry adds the two missing test cases before validation on its own revision.

- 2026-12-18 — Retried T2 at xhigh with the six failures reproduced on its partial candidate (87 passed). T5 now follows T2 so it can use the tested eligibility API, then T3 and T4 follow the shared-file order.

- 2026-12-18 — Split the still-pending S5 shared queue behavior into T6 so it can run alongside admission. T3 retains the live migration checks that need the integrated build.

- 2026-12-18 — Started T6 on the shared filtering rule and stopped, silent-wake and recovery paths.

- 2026-12-18 — T2 xhigh candidate remained incomplete. Trusted rerun passed 88 and failed five (recovery admission, assistant stop guard and the three project generation guards). Next attempt uses Heavy and coordinator-owned runtime validation.

- 2026-12-18 — Started the Heavy T2 retry with the lead’s publicRestartState interface and trusted validation assigned to the coordinator.

- 2026-12-18 — Reviewed all pages of T1's accepted result and held the merge. Its 104 passing tests only exercise source selection before stop. The replacement launches after the machine marks the exact source stopped, but the candidate refuses that state. T1 retries in Heavy to cover that production sequence.

- 2026-12-18 — Started the Heavy T1 retry with stopped-source selection and live-discovery exclusion specified separately.

- 2026-12-18 — T6 accepted (band: self) at `1332d9502f66c6f8d54b221fa6aa122cf30e7274`. Trusted rerun at `3cc2d34adcc4a3320c35127fdf420e32e3ce43fb` passed 205 of 205 tests; the accepted revision adds report evidence only. Live migration and late receipts remain assigned to T3.
- 2026-12-18 — Choice: T6, shared filtering: attach card provenance in the common filter so every migration caller receives it.
- 2026-12-18 — Choice: T6, tests: use a separate answered question to distinguish provenance checks from open-card checks, and use the existing silent/manual fixture to exercise a saved answer during silent wake.

- 2026-12-18 — T1 accepted (band: self) at `a31fd07f2a13fea3d342a41a27194c6dcc52d66c`. Trusted rerun on `ee272d505520daaaf87fde0485549e2e7388e2af`: 105 passed, 1 optional bwrap skip. The accepted revision adds the test evidence only. Both real machine fixtures confirm the stop before testing replacement selection.
- 2026-12-18 — Choice: T1, selection: share special kind, owner identity and project checks across discovery and replacement selection, keep liveness checks in discovery and reject contradictory kind flags.
- 2026-12-18 — Choice: T1, tests: use the production matcher and exercise project fallback, disabled pilot and initialization; use real start, reconnect and stop for each special kind with the fake Codex CLI expecting on-request approval.

- 2026-12-18 — T5 can build against the agreed publicRestartState contract while T2 resolves its remaining fixtures. The real route and popup integration will be checked together once admission lands.

- 2026-12-18 — Started the T5 retry with the agreed restart API and the coordinator running the popup gate outside the worker sandbox.

- 2026-12-18 — T2 accepted (band: self) at `6729f476c1544acf2bae817182ba2ff83bd0eaa3`. Trusted runtime checks at `8b149f9bdb0fd3abf50df1f5283dd3a4a6e15634`: all 97 passed. The accepted revision adds report evidence only. The assistant-off HTTP guard is in the T5 brief.
- 2026-12-18 — Choice: T2, pooled replay: reuse the Archive prepared dispatch fence and settings lock, then reconcile transport failures with the normal attempt machinery.
- 2026-12-18 — Choice: T2, Agents: omit cached restart eligibility for special rows and read their fresh thread snapshot and settings while building the response.
- 2026-12-18 — Choice: T2, tests: use the HTTP machine double behind the actual client, one pending inspection followed by an exact running receipt, canonical generation retirement fixtures without the disconnect side effects, and separate thread identities for synthetic recovery stages.

- 2026-12-18 — T2 is merged. T3 owns only the existing POST messages handler in routes.js. T5 owns GET/POST restart and the request-level guard they need. Kept the hunks disjoint so settlement can proceed while popup validation runs.

- 2026-12-18 — Started T3 on the message hold, stop-confirmed settlement and integrated late-receipt tests with C1.

- 2026-12-18 — Initial T3 returned blocked without source changes. Narrowed its retry to stop-confirmed settlement and C1, and created T7 for the independent message hold and live card migration checks. The workers own separate files and route regions.

- 2026-12-18 — Started the focused T3 retry at xhigh on S4 and the real end-to-end C1 fixture.

- 2026-12-18 — Started T7 on held message routing, project-lead start guards and live card migration evidence.

- 2026-12-18 — T4 can run in parallel with T3. Their live-restart.js ownership is disjoint: T3 is confined to stop-confirmed settlement, T4 to receipt/adoption and the final role-layer rebuild. Their test files are separate.

- 2026-12-18 — Started T4 on adoption and follow delivery, with the first ordinary post-adoption schedule run exercised through the real delivery queue.

- 2026-12-18 — T7's first worker stopped with a small uncommitted routing draft and no integration tests. Preserved the checkout for its retry and narrowed the brief around actual queue delivery and late receipts.

- 2026-12-18 — Started T7’s xhigh retry. T5 is in trusted validation on a scratch clone of the integrated T2 base with the exact popup candidate applied.

- 2026-12-18 — T4’s first attempt left eight lines of implementation in its checkout but no validation fixture. Stopped the worker and preserved the draft for an xhigh retry focused on real queue delivery after adoption.

- 2026-12-18 — Started T4’s xhigh retry. The trusted task gate will cover actual delivery and will reuse the separate native and hub baseline evidence for comparison where applicable.

- 2026-12-18 — T4 accepted (band: self) at `e58a678ae1e61e0d2c3718d2c269a53e4630a375`. Trusted validation at `872c0ff6df0444c9271d13717beddfaa2b2057fa` passed all 160 tests. The accepted revision adds report evidence only.
- 2026-12-18 — Choice: T4, delivery tests: use a native start receipt and a separate assistant fixture to check both dispatch role layers. Remove the pending fact after both hold assertions so the schedule is the next work after adoption.

- 2026-12-18 — Held the T5 merge after bigger-scout review. Its trusted checks passed, but guide prose still requires an ordinary lead checkout for special leads. The new GET also ran before chat GET and could block chat updates when delayed. Retrying with both corrections and an ordering regression test.

- 2026-12-18 — Started the Heavy T5 retry on the two review findings, preserving its previously passing browser and real-route assertions.

- 2026-12-18 — T7’s 226 tests passed, but review found its project-lead HTTP hold branch bypassed the project dispatch gate used by the adjacent ordinary delivery path. Held the merge so the HTTP handler can reuse the existing held project-lead message helper and protect receipt persistence during project retirement.

- 2026-12-18 — Started the Heavy T7 retry with the project dispatch gate and retirement-before-receipt regression as concrete acceptance checks.

- 2026-12-18 — T3 accepted (band: self) at `fbca01d5b52c71e0b8be9ed037f7af72ed2ce928`. The trusted gate at `4ee7e4e7df3a2f2c5f19ccb4afff06640f60085f` passed 98 of 98 tests. C1 through the real machine fixture showed one stopped result and a single paste of that run. The accepted revision adds report evidence only.
- 2026-12-18 — Choice: T3, settlement: reconcile old accepted turns before marking the session stopped for detachment. Interpret an explicit stop-finalized receipt as interrupted on the restart-held lead as well as at confirmed stop, so the periodic reconciler cannot record it as finished first. Genuine completion evidence takes precedence.
- 2026-12-18 — Choice: T3, tests: use the real receipt, migration and late event handlers for repeated settlement. C1 uses the schedule E2E fixture’s stopped-hub mode and restores the runtime capability missing from its test status stub.

- 2026-12-18 — T7 accepted (band: self) at `9a5616b5373bacae9f96cf710a43b1c23a7d08ac`. Trusted check at `26db482f5ea3b93eb6884b94c7687eb6da8dda80`: 227 passed, no skips. The accepted revision adds report evidence only.
- 2026-12-18 — Choice: T7, regression test: wrap the real project dispatch gate to publish the removal marker after the route’s first guard, then verify the canonical key and absence of a saved receipt or new queue entry.

- 2026-12-18 — T5 accepted (band: bigger-scout) at `f3c18eec2e2b7167ad5a6a0e8224e3e1714be72b`. Trusted checks on `c25548705dec297070851d6371d2c28bb9fecfeb` passed 61 Node and 116 browser tests. The two changed fixtures at `988f1393bceade85caea0907357e35bcfb7cdc31` passed all four checks across Chromium and Firefox. The accepted revision adds report evidence only. Captured the implemented popup running the accepted revision in an isolated Chromium fixture and checkpointed that capture.
- 2026-12-18 — Choice: T5, popup polling: allow one restart-state request at a time for the selected conversation with a 15-second timeout. Ignore a response when the selection or local attempt changes. Use existing chat queue indicators while the request is pending and clear stale eligibility on failure.
- 2026-12-18 — Choice: T5, browser and guide: seed a real transcript reply while restart GET is held to test separate polling. Describe reloadable error display as an Agents behavior and the popup’s own pending and error text separately.

- 2026-12-18 — All seven tasks accepted. Remapped shifted guide citations from the comparison base. Integrated C1 passed on `53b2dcfe223c2943eb00ab198861545cf39c6504`, with one stopped outcome and no repeat send. Recorded the build in COMPLETION.md and entered full verification. The lead owns the whole-suite run before pushing.

- 2026-12-18 — Required browser verification reproduced a branch regression at `be46da5a68aae30bc14c146e11a47049c429b5f1`: the existing stopped recovery test at `viewer/test/app-project-lead.spec.js:590` expects the stopped banner hidden after a successful restart. The same Chromium test passes at comparison `7eca611c3bcbddebe0944bc399a0f09647589c06`. R1 will separate the live controls from the stopped banner. The first verifier and trusted browser suite remain pinned to the original code while the fix is prepared separately.

- 2026-12-18 — Started remediation R1 in an isolated worker checkout. Its exact failure and passing comparison are in REMEDIATION-1.md.

- 2026-12-18 — R1 accepted (band: scout) at `622bb152c29e035113610879b328000470bd52f2`. The code candidate `960e83463c951d4364a7f0829625273c31dd5be1` passed the stopped recovery test in both engines and all 116 popup tests. The first combined browser run reported 452 passed, 30 skipped and two failing runs of the same stopped recovery assertion. The separate live region fixes that failure without changing the assertion.
- 2026-12-18 — Choice: R1, styling: reuse the stopped banner’s layout for the separate live restart region.

- 2026-12-18 — Original verification session stayed active without a usable final report on the superseded revision. Reconciled its slot, preserved its evidence and confirmed the exact stop before opening the check on corrected code. The first attempt’s confirmed browser regression and comparison are recorded in REMEDIATION-1.md.

- 2026-12-18 — R2 accepted (band: self) at `40bfd9a848d48d2882bb35f78dd20e626453b092`. Trusted runs on that revision passed 106 machine tests with one baseline skip and all 77 viewer tests. The reported exact refusal migration, pending and accepted protections match source.
- 2026-12-18 — Choice: R2, native contract: use scoped finalization to expose a durable refusal as unsent without a redundant journal write. Leave ordinary receipt lookup unchanged.
- 2026-12-18 — Choice: R2, fixture: use the production machine request handler and retained native journal for the old lead. Count the replacement submission in the viewer fixture and retain the terminal fixture.
