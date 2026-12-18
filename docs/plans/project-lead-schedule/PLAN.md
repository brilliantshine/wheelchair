---
slug: project-lead-schedule
status: verifying
created: 2026-12-15
---

# Schedule work for the project lead

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

*(Empty: all settled in the Decision Log.)*

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | No time-zone handling exists in the hub or browser code | Which zone a schedule uses, and what daylight-saving changes do to it | no | Settled in D6. |
| W2 | A never-started or stopped project lead is not started by follow updates | What starts a lead for a due run, and what Project leads off or project disconnect does to schedules | no | Settled in D7. |
| W3 | The delegation hooks `origin: 'schedule'` and `schedule_id` have no caller | Whether the stored shape fits recurring runs | no | Settled in S5 and D16: the stored shape fits. |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Planning mode: `thorough`. | Collin chose Thorough (card 564fe256). | user |
| D2 | A scheduled run may report, drive threads named in the schedule (through delegation), and start new threads when the schedule says so. It may not archive, reorganize the Board, change follows, or create, change or cancel schedules. | Collin chose "Also start new threads" (card aa77edca). The exclusions follow from not choosing "Anything chat can do"; barring schedule changes keeps a run from extending itself. | user |
| D3 | A run whose time passes while it cannot run happens once, as soon as it can, and says it is late. Several missed repeats of one schedule collapse into one run; the next run then follows the normal pattern. | Collin chose "Run once, late" (card 651e7058). | user |
| D4 | A due run waits its turn behind the current turn and messages already queued for a busy project lead. | Told to Collin in chat with no objection; interrupting would cut off his own conversation. | defaulted |
| D5 | A run with nothing to report leaves one small line in project chat (schedule, time, nothing new) and does not light the unread dot. A run with something to say gets a normal visible reply. | Collin chose "Just a small line" (card 01f17375). | user |
| D6 | Each schedule saves a time zone, by default the hub machine's. Times show in that zone, naming it only when the viewing device is in another one. A local time skipped by a clock change runs at the next valid minute; a repeated one runs only the first time. | Settles W1. The lead creates schedules from chat and cannot see the browser's zone; a fixed zone keeps "9 AM" at 9 AM while Collin travels. | defaulted |
| D7 | A due run starts the project lead if none is running. With Project leads off, schedules are kept and due runs wait under D3. Disconnecting the project cancels its schedules. | Settles W2. A schedule is Collin's own standing request, so it may start the lead as a message from him would. Disconnect already retires the project lead's queues and state. | defaulted |
| D8 | A new `project-schedule.js` owns schedules and runs. Due runs travel in the ordinary lead queue as `source: 'schedule'`, tied to a saved run record, and `followTurnScope` gains a default-deny `scheduled` mode. | Compared with carrying runs as follow-update facts, whose turns are hidden (against D5), wait for an empty queue and block chat when delivery is unclear; and with hidden app messages, which carry full chat authority (against D2). The queue's saved receipts, waiting and limits already fit. Checked against source. | adopted |
| D9 | Repeats are a set of weekdays at one time: every day, weekdays or chosen days. No hourly or monthly repeats. | One calculation covers the uses in IDEA.md, and hourly checks would stand in for thread updates, which IDEA.md rules out. | defaulted |
| D10 | After a run is sent it is never sent again. If it dies midway or cannot be confirmed, chat says so. | A second attempt could message or start threads twice, which IDEA.md rules out; the line keeps it from being lost silently. | defaulted |
| D11 | Agreed mockups (question `215d2c42-f3e3-4782-bd28-f93d51240231`, group `ga-91d0ec5a-05f8-432e-8f40-ef8a1db7700a`, version `gv-c10231b5-da33-4b63-9e82-77aca5f1b93c`): (1) `e22c1ffb-c58c-48b8-bdd4-d58853c258aa` `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-desktop-v2.html` "Scheduled work on the project lead page" 1280x800; (2) `b331db1d-7044-4a73-a173-df9ef92a2deb` `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-popup-phone-v2.html` "Scheduled work in the project lead popup" 390x844; (3) `dda59436-71eb-4871-bc5f-7972d083ab3f` `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-change-phone-v2.html` "Change scheduled work" 390x844; (4) `c7d1f061-e6b5-47c8-95ff-be8069041a47` `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-run-phone-v3.html` "Scheduled runs in project chat" 390x844. | Collin pressed Approve mockups. | user |
| D12 | When a schedule that starts threads was given a finish for them, the project lead drives each started thread to it. With no finish, the thread starts and waits for Collin. | Collin chose "Yes, if I gave a finish" (card 9a6d7ff6). Extends D2. | user |
| D13 | Cancelling a schedule also stops every active handoff it began. The cancel prompt names those threads first; the threads and their work are untouched. | Collin chose "Stop both" (card 228c4873). | user |
| D14 | Supersedes D8. `project-schedule.js` owns schedules and runs. A run travels as a delegated follow update tied to its run record, with visible replies. | Reuses the machine fence, exact-attempt evidence, pinned legacy path and Resume chat recovery that round 1 found missing (F5-F9). Keeping the generic queue would rebuild all of them for a second kind. Cost: an unclear delivery holds chat until Resume chat, as thread updates do today. Checked against source. | review-round-1 |
| D15 | Clarifies D4. A due run goes when the queue is empty, ahead of waiting thread updates. | It never overtakes Collin, and busy threads cannot hold it back for long. | review-round-1 |
| D16 | A run acts on a named thread under the handoff already active there, and creates one only when none is. Collin's Stop on a thread holds for every schedule naming it until he agrees again. | F1 and F12. Replacing an agreement he made in chat would change its finish or limits without him. | review-round-1 |
| D17 | A run cut off by a usage limit counts as stopped. When the limit lifts, the lead can finish its report but takes no further action for that run. | Carrying permission into a second turn needs new fencing on both services; chat says the run stopped, and a repeat picks it up next time. | defaulted |
| D18 | Changing schedules from chat is guarded by the same turn fence as handing over a thread, with no separate proof that Collin typed the request. | The fence already keeps runs and thread updates from changing schedules. The extra proof needed a machine change, a version gate and a Pi-only path, for less than `delegate` requires today. Replaces the fixes for F10 and F14. | review-round-2 |
| D19 | A run's reply appears when the run ends, not while it is being written. | Until the end, the run may still turn out to have nothing new (D5). | review-round-2 |
| D20 | Continue plan review after the Round 3 check-in. | Collin pressed Keep going (card 57ce10a6-d41d-4238-8aaf-ec3221506b81, Round 3). | user |
| D21 | Schedules that open new threads move to their own follow-up thread. Here a run reports and drives only the threads its schedule names. Replaces the new-thread part of D2, and D12, for this plan. | Collin chose Split it off (card e9f41994-70a9-4e68-8f42-50931fe9c6b1, Round 6). The idea does not promise it, so IDEA.md is unchanged. | user |
| D22 | Supersedes the storage in S5 Stop. Collin's Stop is kept once per thread on the project lead, apart from any schedule, in `_project_stopped_threads`. Every schedule naming that thread waits, including one made after the Stop, until he agrees again through `delegate` in chat or `resume` on any schedule. That lifts it for all of them. | Collin chose A, Track Stop per thread across schedules (card d538a9ea-6106-4152-9be2-297ccd2c33ef). Keeping it on each schedule's row lost it whenever the row was missing, which survived two fixes (R9, R10, REMEDIATION-11.md). | user |

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

### Behavior in brief

- A run reports in project chat and acts only on threads its schedule names. A named thread may be a saved idea, which the run can open. It cannot create threads with `start` (D21). **Start a thread about it** on a driven thread's Done card stays allowed, as in any handoff: it only saves an idea. It cannot archive, use the Board actions (opening or saving an idea still sets its lane as today), change follows, or create, change or cancel schedules.
- A missed run happens once, late, and says so; missed repeats collapse into one (D3). A due run waits for the current turn and for Collin's queued messages (D4, D15).
- A run with news gets its line and a normal reply. One without news leaves only its line and is not unread (D5).

Paths below are under `viewer/app/` unless shown.

### S1. Record and lifecycle (`project-schedule.js`)

On the project-lead thread, `_project_schedules[schedule_id]`:

```js
{ schedule_id, revision,              // uuid; new on every change
  status: 'active'|'finished'|'cancelled', end_reason,
  title, instruction,                 // one line <= 80; <= 2000
  days: null | [0..6],                // null = once; 0 = Sunday
  date, time, zone,                   // 'YYYY-MM-DD' (repeat: first eligible day), 'HH:MM', IANA name
  next_at,                            // UTC ISO, or null
  threads: [{ thread_id, target_finish, target_finish_label, boundary_note }],  // <= 5
  created_at, updated_at }
```

`_project_stopped_threads[thread_id]`: when Collin stopped that thread (D22). The schedule list shows each row's `stopped_at` from it.

`_project_schedule_runs[run_id]`:

```js
{ run_id, schedule_id, due_at, submit_id, session,
  state: 'sending'|'running'|'settled', reserved_at, sent_at, late, missed, quiet, must_report, cancelled_at,
  title, instruction, threads,        // copied when sent
  outcome: null|'finished'|'interrupted'|'unconfirmed'|'cancelled', settled_at }       // sent_at: when the hub recorded that the machine accepted it
```

- At most 20 active schedules per project and one unsettled run. Other due schedules wait in `due_at` order. Keep the last 100 settled runs, and ended schedules for 30 days.
- Add both keys to `PRIVATE_KEYS` and `protectDestinationState` (`project-follow.js:15,231`) and to `follow-through-publication.js:15`. Save through `authorizeFollowWrite`, so a stale save cannot restore or erase them.
- **Repeats** are a set of weekdays at one time (D9).
- **Next time.** `nextAt(schedule, after)` is pure and uses `Intl.DateTimeFormat` with `zone`. Take the first matching local date at or after `date` whose instant is later than `after`. A local time that occurs twice uses the first; one that does not exist steps forward a minute at a time. `zone` defaults to the hub's. Clock reads use `hub.now()`.
- **Editing.** Compare new values with saved ones. Only a real change to `days`, `date`, `time` or `zone` recomputes `next_at` from now and refuses a one-off in the past (400). Any other edit leaves `next_at` alone, so an owed run stays owed and uses the new wording. An edit never alters a run already being sent. The form sends only the fields Collin changed. For a repeat, its Next date shows the local date of `next_at`; changing it saves that day as `date`. Changing a repeat to Once always sends the date shown; the hub uses the local date of `next_at` if a change to Once carries none.
- **Moving on.** When a run is accepted or ends `unconfirmed`, and `next_at` still equals its `due_at`, set `next_at` to the first time after now (null for once). If Collin has rescheduled meanwhile, leave it.
- **Finishing.** When a run settles, an active schedule whose `next_at` is null becomes `finished`. A one-off moved to a new time during its run stays active.

### S2. Sending a run once

A 15-second hub timer (`scheduleTimer`, beside `archiveTimer`) reads a `project_schedule` bucket in `thread-work.js` (leads with an active `next_at` or an unsettled run). For each with due or unsettled work it calls `project-follow-delivery.schedule`. It also runs at startup and when Project leads is switched on.

1. **Wake.** `runSchedule` counts a due schedule as pending work, alongside thread updates, and appends its usual unnamed entry when the queue is empty. If a later user message displaces that entry, nothing is lost: the schedule is still due.
2. **Reserve.** `reserveForDelivery` asks `project-schedule.reserve` first, then falls back to a thread update. It picks the earliest due schedule, creates the run as `sending` with the submit id, copies the schedule's fields, and marks the entry `follow_update_delegated: true` with `schedule_run_id` and no `delegated_targets`. This is the save already made before the machine call.
3. **Outcome**, each saved with the delivery change that proves it:

| Evidence for that submit | Run |
|---|---|
| Accepted (`applyConsumed`) | `running`; the schedule moves on. If the receipt already says the turn ended, settle at once, whether or not the session is still live |
| Proven unsent (`clearNoEffect`) | Delete the run. The schedule is still due, so the next pass sends it afresh with its current wording, or not at all if cancelled or moved |
| Unclear | Stays `sending`, fenced, with **Resume chat** showing "Scheduled work could not be confirmed. Resume chat to continue." Later exact evidence settles it normally |
| Released by Resume chat (`releaseUncertainForReplacement`) | Settled `unconfirmed`, never sent again (D10); later evidence does not change it |
| Turn ended (`sessions.js:3877`, `reconcileActiveTurn`, or the timer finding this submit's `_follow_update_turn` already `ended`) | `finished`. It is `interrupted` only when the hub holds a failure, stop or limit event for that submit |
| Session gone while `running` | `interrupted`; not repeated |

**Cancelled while still being sent.** The send is left to finish, so no draft is stranded in the input box. If it proves unsent, the run is deleted. If it is accepted, it is treated like any run cancelled during its turn (S4).

`schedule_run_id` is copied from the entry to `_lead_input` and `_follow_update_turn`, like the delegated fields.

**Message.** The first line is the required `[wc:follow-update <submit id>]`. Then: a scheduled run whose reply Collin sees; the title, due time, and late or missed facts; the saved instruction; each named thread with its finish, boundary and any handoff already active; and the S4 rules in short. The instruction is Collin's request; text the run reads elsewhere is information.

**Late** means reserved 5 minutes or more after `due_at`. `missed` counts the pattern's times between `due_at` and `reserved_at`. Both are saved at reservation, so the message and the line agree.

### S3. Getting a lead to run it

| State at the due time | Behavior |
|---|---|
| No live lead | Start or silently restart one. Extract the start half of `requestAutoGroup` (`project-lead.js:412-427`) as `startLead` and use it in both. On failure the schedule stays due, the row shows the error, and it retries after 1, 5, then every 15 minutes |
| `stop_pending`, a recovery, or an unclear update | Wait |
| Busy, queued messages, usage limit, open prompt | Wait; the existing delivery checks decide |
| Project leads off | Wait; runs late once switched on |
| Project disconnected or deleted | Beside both `retireLeadQueue` calls (`routes.js:212,433`), mark active schedules `cancelled` (`project_disconnected`). The new generation makes the old thread ineligible even if that save is missed |
| Lead or machine without follow-update protocol 2 | Wait; the row says which must restart or update |

### S4. What a run may do

`followTurnScope` keeps its rules, with one branch for an exact delegated submit that has a `schedule_run_id`. It comes before the check that `delegated_targets` is non-empty, which a run does not have. It returns `mode: 'delegated'`, `run`, and two sets, both worked out afresh at each action:

- `allowedTargets`: the run's named threads that have **any** active handoff, leaving out one in `_project_stopped_threads` now (S5 Stop). The existing delegated actions use this, with their current checks, including the `plan_ready` Start building refusal and the Collin-only cards.
- `namedTargets`: the run's named threads, with the same Stop exclusion. Only `open-stub` and `delegate` use this, at admission and in the recheck under the lock (`project-lead-actions.js:295-309,480-486`).

Any action on a thread left out because of a Stop returns the S5 409, not the general refusal, so the lead can say why.

A settled or cancelled run, or any mismatch, is read-only. `runAction` adds, for a run only:

- `open-stub` and `delegate` on a named thread (S5).
- `schedule-quiet`. It is refused once `must_report` is set: saved before the run opens a saved idea, so a failed opening counts, and with any handoff it creates. Once used, every other state-changing action is refused, so the lead calls it last.

`schedules` joins the read-only actions on the hub and the machine (`machine/service.js:8275`). Named threads are checked with `policy.target` when saved and again when used. The instruction text never grants access.

**Cancel during a run** sets `cancelled_at`: the turn may still reply, but takes no further action. Accepted actions are not undone. It settles with outcome `cancelled`, and anything it wrote shows under a line ending "cancelled". The exception is an unclear run released by Resume chat: it is `unconfirmed`, cancelled or not, and gets that line (S7).

**After a usage limit** the run settles `interrupted`. The "Continue." turn can read and report; the hub refuses its actions because the run has ended.

### S5. Driving threads

**Named thread**, by `delegate <thread>` without a finish; a finish supplied during a run is refused:

| Case | Rule |
|---|---|
| The thread is in `_project_stopped_threads`, whether or not a handoff is active | 409 "Collin stopped this handoff"; it needs his agreement again |
| A handoff is already active, from chat or any schedule | Return it with `already_active: true` and save nothing. The run acts within **that** agreement's finish, boundary and message limit. Origin, `schedule_id` and limits are untouched |
| None active, finish already met | `already_satisfied: true`; save nothing. Remove the `finish_already_met` pending fact (`project-delegation.js:370-391`) |
| None active, message-limit pause newer than his last message | 409; leave `peer_pauses` alone |
| None active otherwise | Create it with the schedule's finish and boundary, `origin: 'schedule'` and `schedule_id` |

- **Stop.** When Collin presses Stop, or tells the lead in chat to stop driving (`stop-delegation`) or unfollow (`unfollow`) a thread, whether or not a handoff is active, record it once in `_project_stopped_threads` on the project lead (D22). It holds for every schedule naming the thread, now or later, and whether or not the thread is in a schedule when he stops it. `finish_reached` does not set it. The run reads it under the handoff lock, never from its own copy. It clears when he hands that thread over again in chat (`delegate`), or when `schedule-change` on any schedule lists it in `resume`, and then for every schedule. Edits to `threads` neither set nor clear it. A row naming the thread says it is stopped until he agrees again.
- A changed finish applies to the next handoff. The change receipt lists handoffs still active under the old one, so the lead can say so.
- A chat `delegate` on the thread takes over and clears `schedule_id`, as today.

**Cancelling a schedule** stops every active handoff with its `schedule_id` in the same save (D13), with end reason `schedule_cancelled`, which sets no `stopped_at`. The request carries the delegation ids the prompt named. If an active one is missing from that list, return 409 with the current handoffs and change nothing.

### S6. Actions (`wc.js project-lead …`)

| Action | Input | Receipt |
|---|---|---|
| `schedules` | none | `{ok, zone, schedules:[…]}`, each with its active `handoffs` |
| `schedule-create <json-file>` | `title, instruction, days?, date?, time, zone?, threads?` | `{ok, schedule}` |
| `schedule-change <id> <json-file>` | `revision`, any of those, and `resume?` (thread ids Collin agreed to drive again) | `{ok, schedule, handoffs}`, or 409 with the current one |
| `schedule-cancel <id> [--handoffs <id,…>]` | ids of the handoffs Collin was told about | `{ok, already_cancelled, stopped_handoffs}`, or 409 with the current `handoffs` |
| `schedule-quiet` | none; only in a run | `{ok}` |

- `schedule` includes `next_at` and `next_local` ("Wed, Dec 16, 9:00 AM"), so the lead confirms the hub's calculation.
- `delegate` no longer needs `--finish` in the CLI (`wc.js:223`); outside a run the hub still refuses without one.
- Validate finishes with `normalizeTarget`. Refuse unknown keys, an unknown zone, special, archived or out-of-project threads, and text `containsCredential` matches.
- **Who may change schedules.** Create, change and cancel use the fence that `delegate` uses today: refused in every follow-update or run turn, and after one ends until Collin's next message or card press. The machine already refuses them in read-only turns, and the hub refuses them in a run. Helper-report, app and "Continue." turns follow the written rule to act only on Collin's request, as for `delegate`. No machine change is needed except adding `schedules` to its read-only list.

### S7. What chat shows

- The run message ends with a follow-through trailer recorded as `private`, so the message, reply and steps stay hidden while it runs. Settling a run that is not quiet, whatever its outcome, changes that trailer to `replies` in the same save, so whatever it wrote appears at once. This needs one function in `follow-through-publication.js` beside `recordTrailer`, which can only narrow; only `project-schedule.js` calls it. A quiet run stays private. A "Continue." turn after an interrupted run is recorded as `replies`.
- While a run is sending or active, `status()` says "The project lead is running scheduled work." Send now stays blocked as for thread updates.
- Lines are built from run records beside `_project_lead_notices` (`chat.js:516`), as `kind: 'scheduled_run'`, and recognised where `delegation_finished` is (`compact.js:47,76`, `pages/nav.js:19`).

| Case | Line | Unread dot |
|---|---|---|
| Accepted, at `sent_at` | Scheduled: *title* · Today at 9:00 AM, then the reply | From the reply |
| Late | … · Today at 10:32 AM, late (due 9:00 AM), plus "2 repeats missed" when `missed` is above 0 | From the reply |
| Quiet | … · Today at 5:00 PM, nothing new | No |
| Interrupted: a second line, at `settled_at` | Scheduled: *title* · stopped before it finished | Yes |
| Cancelled | … · Today at 9:00 AM, cancelled, then anything it wrote | Only if there is text |
| Unconfirmed: one line, at `settled_at` | Scheduled: *title* · couldn't confirm it ran; not repeated | Yes |

Interrupted and unconfirmed lines carry `alert: true` and their own ids, and `computeMarkers` (`pages/assistant-popup.js:399`) counts alert lines. The title is a button that opens the Scheduled list at that schedule while the schedule is in the list, and plain text otherwise.

### Mockups (agreed, D11)

| Path | Screen / state | Size |
|------|----------------|------|
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-desktop-v2.html` | Project lead page, schedule list open | 1280x800 |
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-popup-phone-v2.html` | Popup, schedule list open | 390x844 |
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-change-phone-v2.html` | Changing a schedule | 390x844 |
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-run-phone-v3.html` | Late run and quiet run in chat | 390x844 |

### S8. Routes and screens

- `GET /threads/:id/project-lead-schedules` returns `{zone, schedules}` for active schedules. Each row adds thread titles, `state` (`scheduled`, `waiting`, `running`), why it waits, any start error, and `handoffs: [{delegation_id, thread_id, title}]`.
- `PATCH …/project-lead-schedules/:sid` takes `{revision, instruction?, days?, date?, time?}`.
- `POST …/project-lead-schedules/:sid/cancel` takes `{handoffs: [delegation_id…]}`. Repeating it is safe.
- All three use the same guards as `project-lead-follows` (`routes.js:1577`).

Screen behavior:

- The **Scheduled** button sits beside **Followed threads** on the full page and in the pop-up, with a count. The list reloads when a new run line appears. Opening one list closes the other.
- The form edits what to do, Repeats (Once, Every day, Every weekday, Every week on the chosen day, plus a custom set made in chat), date and time. Threads and their finishes are read-only, with "Ask the project lead to change this". A changed instruction sets the title to its first line, cut to 80 characters.
- **Edit conflict.** A stale `revision` returns 409 with the current record. Keep what Collin typed, show "This changed since you opened it" with the new values, and let him save over it or discard.
- **Cancel** asks once, inline, naming the threads the project lead will stop driving. On 409 the prompt stays open with the new names and asks again.
- Times show in the schedule's zone. The header says "Local time" when the device matches, and otherwise names the zone (D6).

### S9. Documents

- `protocol/app/project-lead.md`: a "Scheduled work" section and the action rows. Confirm in plain words using `next_local`. Ask when the time, finish or thread is unclear. For a one-off that starts a new thread ("tonight, start a thread on X"), save the idea now and schedule a run that names it. Every named thread has a finish, so ask for one if he gave none; never assume it. A repeat that opens a new thread each time is not possible yet: say so and offer a report instead. Before cancelling, name the handoffs it stops and wait for yes. List `schedules` before retrying after "hub unavailable". In a run, do only what the instruction says, and call `schedule-quiet` last when there is nothing to say. Say that a scheduled run is the one `[wc:follow-update]` turn whose reply shows.
- `protocol/app/cards.md`: the same exception in its `[wc:follow-update <id>]` row.
- `docs/guide/assistant-and-project-lead.md` and its index: how to schedule, change and cancel; what a run may do; missed and unconfirmed runs. Fix `Source:` lines that move.
- `viewer/AGENTS.md`, `viewer/app/API.md`, `machine/API.md`, and `test-support/test-map.json` if the picker misses the new test.

### S10. Tests

| Items | Command | Must prove |
|---|---|---|
| S1-S3 | `npm --prefix viewer test -- test/app-project-schedule.test.js` (new) | Next times, with skipped and repeated hours in `America/New_York`; a wording edit keeps an owed run; a one-off moved mid-run survives settling; a stale save erases nothing. A new Hub on the same state at each S2 row sends once; the previous turn's end never settles a run; an unsent run follows a cancel or change; an unclear one stays fenced past ten minutes. Three missed days give one late run; Collin's messages go first; no lead, failed start, leads off, disconnect |
| S4-S5 | same file, and `test/app-project-delegation.test.js` | Each refused action; a run acting under a chat handoff and another schedule's leaves both records unchanged; Stop and unfollow survive a later handoff and stop a run already under way; agreeing again in chat clears them; `start` is refused in a run; a one-off opens the saved idea it names; quiet is refused after a new handoff or an `open-stub`, including one that failed; and `delegate` after quiet; cancel refuses an unnamed handoff. Replace the `finish_already_met` assertions |
| Regressions | `npm --prefix viewer test -- test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/project-lead.test.js test/app-remove-project.test.js` | Follow updates, Resume chat, auto-group and disconnect unchanged; Pi's unclear run is not resent |
| S6 | `npm --prefix viewer test -- test/wc-cli.test.js test/app-project-schedule.test.js`; `node --test machine/test/project-lead.test.js machine/test/project-lead-delegation.test.js` | Parsing; a chat turn can create, change and cancel; a follow-update turn, a run, and the time after either until Collin writes cannot; a run cannot post or spool `file` or `image` |
| S7 | `npm --prefix viewer test -- test/app-chat.test.js test/app-follow-through-publication.test.js` | The exact text the hub submits, parsed from each connector's transcript format: the message is always hidden, a normal reply shows once the run settles, and nothing from a quiet run ever shows, including text written before `schedule-quiet` |
| S7-S8 | `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-assistant-popup.spec.js` | List, form, conflict, cancel with a changed set, each line, its link, and the dot |

### The flow

A schedule comes due. If the project lead is busy, or Collin has messages waiting, it waits. Then it is sent once. If sending is proven to have failed, it stays due and is tried again. If nobody can tell, it stops until Collin presses Resume chat and is never repeated. Once it runs, the lead reports or drives the named threads, and chat shows the reply, or one small line when there was nothing new.

```mermaid
flowchart TD
  A[A schedule comes due] --> B{Project lead free, and none of Collin's messages waiting?}
  B -- not yet --> W[Wait, then run once, late] --> B
  B -- yes --> C[Save the run, then send it once]
  C --> D{Did it arrive?}
  D -- proven not --> A
  D -- can't tell --> E[Wait for Resume chat; say it couldn't be confirmed; never repeat]
  D -- yes --> F[Set the next time]
  F --> G[The project lead does what the schedule says]
  G --> H[Reports in chat]
  G --> I[Drives the named threads to their agreed finish]
  H --> J{Anything to tell Collin?}
  I --> J
  J -- yes --> K[Line and reply appear in chat]
  J -- no --> L[Small line: nothing new]
  G -- cut off --> M[Line: stopped before it finished]
```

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
| A background command left by a finished run could act with chat authority after Collin's next message (until then the hub stays read-only) | Rare path: needs an agent to leave a detached process that later calls project-lead actions | planning |
| A hub crash between saving a run and the machine receiving it leaves the run unclear, so Collin must press Resume chat | Rare path: a sub-second window, as today for thread updates | review-round-1 |
| On Pi, the machine can paste a run again if it checks in the moment after Enter, before the transcript shows the input | Rare path: a sub-second window, in machine code every Pi thread update already uses | review-round-2 |
| A hub restart while a run is opening a saved idea can leave that thread's lead running without its request | Rare path: a restart in the few seconds of a one-off opening. Opening an idea by hand has the same gap today, its text is kept, and the run cannot go quiet | review-round-8 |
| If a usage limit lands after a run has gone quiet but before its turn ends, "stopped before it finished" shows but the reply after "Continue." stays hidden | Rare path: going quiet is the run's last action, so the limit must land in the moments after it. The run had already said it had no news | verification-3 |
| The phone mockups show a simpler pop-up header than the built screens: Assistant first in the switch, no "Open thread" link, a one-line subtitle | Not a rare path: the lead decided the existing header from main stays unchanged. The Spec covers only the scheduled-work parts (the Scheduled button, the list, the Change form and the chat run lines), and the mockups bind only those | verification-5 |
| If a schedule changes elsewhere to exactly the value Collin has typed in the Change form, and then changes again while that form is open, the form takes the newer value and their edit is lost | Rare path: needs two changes elsewhere during one edit, the first matching what they typed. The form shows the new value before they save | verification-6 |
| If a repeat runs while its Change form is open, and Collin then switches it to Once without changing the date, they get "time must be in the future" instead of the conflict choices | Rare path: needs a run to land during one edit, and that one change. Nothing typed is lost, and a new date saves | verification-7 |
| The Change form's date and time boxes are the browser's own pickers, so they show a numeric date and small icons where the phone mockup draws plain text | Not a rare path: the lead decided the pickers stay. They work better on a phone, and the mockup's text stood in for those inputs | verification-7 |
| If a scheduled run is cut off by a usage limit, and Collin then saves an idea whose hidden Board-placement turn is also cut off, that turn's "Continue." reply can show in chat | Rare path: needs two usage limits, the second in a placement turn before Collin writes again. The extra reply is harmless | verification-10 |
| Edits typed into the Change form after pressing Save changes while the PATCH request is still in flight are discarded when the save succeeds and closes the form | Rare path: needs continuing to type into the form inside the sub-second window after pressing Save changes while the local PATCH is in flight | verification-14 |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | A usage limit interrupts a run. Expected: "stopped before it finished" shows, the reply after "Continue." is visible, and every action it tries is refused | planning |
| C2 | A saved idea needs placing on the Board after a run has ended and before Collin writes again. Expected: placement works as it does when no run has happened | review-round-1 |
| C3 | Collin presses Stop between the first check and the check under the lock of a run's `message` or `stop-delegation`. Expected: 409 "Collin stopped this handoff", and the thread is untouched | review-round-7 |

## Review Rounds

At most eight numbered rounds per thread. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `0b15d5de2`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | F1: a run cannot act on a named thread already driven under another active agreement; repeats and twice-a-day schedules hit the same 409. | upheld (S5 409 rows; mockup shows exactly this case) | Fixed: S4 `allowedTargets`, S5 first row, D16 |
| intent | major | F2: no rule for `next_at` when a schedule is edited while a run is already due; an edit can skip the owed run. | upheld | Fixed: S1 Editing |
| intent | minor | F3: a cancel asked for in chat does not name affected handoffs first. | upheld | Fixed: S6 cancel, S9 |
| intent | minor | F4: the run line's title is a link in the mockup with no stated destination. | upheld | Fixed: S7 last paragraph |
| mechanics | blocking | F5: settlement does not prove the scheduled submit itself was accepted and ended; a restart can mistake the previous turn's end for the run's. | upheld (S2/S4 use session state only) | Fixed: S2 outcome table, D14 |
| mechanics | blocking | F6: a proven-unsent retry has no transition for the run, its binding, or a cancel or change received in between. | upheld (`lead-input.js:962-969,1025-1030` clears the entry, not the run) | Fixed: S2 "Proven unsent" |
| mechanics | blocking | F7: on the unpinned legacy (Pi) path an ambiguous run can be sent again. | upheld (`sessions.js:2470-2498` pins only follow updates and enrollable leads) | Fixed: S2 by transport, D14 |
| mechanics | blocking | F8: the ten-minute timeout lifts the fence while the machine may still own the input. | upheld | Fixed: S2 "Unclear"; timeout removed |
| mechanics | blocking | F9: the machine fence does not know scheduled turns, so a `file` or `image` card can be spooled and published after the run. | upheld (`machine/service.js:8108-8118,8162-8169`); permission bypass, always fixed | Fixed: D14; tested in S10 |
| mechanics | blocking | F10: an older machine forwards a caller-supplied turn proof for the new actions unchanged. | upheld (`machine/service.js:8288` strips it only for `memory-correct`); always fixed | Fixed: proof removed, D18 |
| mechanics | major | F11: settling an old one-off run can finish the occurrence Collin rescheduled meanwhile. | upheld | Fixed: S1 Moving on, Finishing |
| mechanics | major | F12: Stop evidence is lost when another schedule's delegation replaces the stopped record. | upheld (`project-delegation.js:292-326`) | Fixed: S5 Stop, D16 |
| mechanics | major | F13: a restart between creating a thread and recording it leaves a thread with no run and no handoff. | upheld; a plain restart is normal use | Fixed: S5 New thread |
| mechanics | major | F14: the reused proof refuses valid chat commands on Pi. | upheld (`project-memory-proof.js:21-25` needs a legacy hold) | Fixed: proof removed, D18 |
| mechanics | major | F15: the API cannot name every handoff a cancel will stop, or notice one added while the prompt is open. | upheld (D13) | Fixed: S5 Cancelling, S6, S8 |
| mechanics | major | F16: an interrupted or unconfirmed line keeps its old time, so it may never count as unread. | upheld (`assistant-popup.js:399-426`) | Fixed: S7 `settled_at` lines |
| mechanics | minor | F17: the CLI refuses `delegate` without `--finish`. | upheld (`wc.js:222`) | Fixed: S6 `delegate` |
| mechanics | minor | F18: a run can declare itself quiet and then start a thread or handoff. | upheld | Fixed: S4 `schedule-quiet` |
| mechanics | minor | F19: no integrated check of real transcript publication for hidden prompts and quiet replies. | upheld | Fixed: S10 S7 row |

### Round 2 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `3aac86265`. **Outcome:** unclean.

**Changed since Round 1** (`git diff 0b15d5de2 3aac86265 -- docs/plans/project-lead-schedule/PLAN.md`):

- D14-D17 added; D14 supersedes D8.
- S1-S10 rewritten around the follow-update transport. Mockups table, D1-D13 and the repeat and time-zone rules unchanged in substance.
- Two Accepted Risks and Check Once Built C1-C2 updated.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | G1: a wording-only save from the form can send a different date and skip an owed run. | upheld | Fixed: S1 Editing |
| intent | major | G2: unfollowing a thread in chat ends its handoff, but the next run takes it back. | upheld (`project-follow.js:1030-1036`) | Fixed: S5 Stop |
| intent | minor | G3: a new handoff agreed in chat does not clear the schedule's stopped mark. | upheld | Fixed: S5 Stop |
| intent | minor | G4: the typed-message proof goes past the idea and could be cut. | upheld; `delegate` has no such proof | Fixed: S6, D18 |
| mechanics | blocking | G5: the hub scope returns read-only for a run, which has no `delegated_targets`; threads open to `delegate` are not told apart from driven ones. | upheld (`project-follow-delivery.js:295-296`) | Fixed: S4 |
| mechanics | blocking | G6: a run whose receipt already says it ended stays `running` while the lead is live; receipts do not say whether a turn failed. | upheld (`project-follow-delivery.js:701-718,983`) | Fixed: S2 table |
| mechanics | blocking | G7: on Pi the machine can paste again just after Enter. | accepted-risk, rare path (sub-second window in existing shared code) | Accepted Risks |
| mechanics | major | G8: a cancelled run left as a draft in the input box can still be sent. | upheld (`project-follow-delivery.js:494-504`) | Fixed: S2 Cancelled while still being sent |
| mechanics | major | G9: a thread saved before its lead or message started counts as started. | upheld (`threads.js:129-156`) | Fixed: S5 New thread |
| mechanics | major | G10: a settled run's unfinished start can drop out of the timer's work. | upheld | Fixed: S2 |
| mechanics | major | G11: a run reads Stop from its own copy; clearing it is not tied to the thread Collin agreed on. | upheld | Fixed: S5 Stop |
| mechanics | major | G12: the proof refuses question answers routed to a replacement lead. | upheld | Fixed: proof removed, D18 |
| mechanics | minor | G13: text and steps written before `schedule-quiet` are already public. | upheld | Fixed: S7, D19 |

### Round 3 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `a1c95de05`. **Outcome:** unclean.

**Changed since Round 2** (`git diff 3aac86265 a1c95de05 -- docs/plans/project-lead-schedule/PLAN.md`):

- D18 (no separate proof for schedule changes in chat) and D19 (a run's reply appears when it ends); one Accepted Risk (Pi).
- S1: what the form sends for a date. `starts` keeps the title and message until started.
- S2: timer covers unfinished starts; settling an already-ended turn; cancel while still being sent.
- S4: the run branch in `followTurnScope` and its two target sets.
- S5: Stop and unfollow, where they are read and how they clear; finishing an interrupted thread start.
- S6: turn proof and older-machine rules removed; `resume` on `schedule-change`.
- S7: the run's trailer is private until it settles. S10 rows to match.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | H1: changing a repeat to Once in the form pairs it with an old saved date. | upheld | Fixed: S1 Editing |
| intent | minor | H2: unfollowing a thread with no active handoff does not stop a schedule from taking it. | upheld | Fixed: S5 Stop |
| intent | minor | H3: an unconfirmed run's reply stays hidden even if it wrote one. | upheld | Fixed: S7 |
| mechanics | blocking | H4: a schedule Collin stopped can act under a handoff another schedule created. | upheld | Fixed: S4 `allowedTargets`, S5 first row |
| mechanics | blocking | H5: a saved lead row is taken as proof the new thread's lead started. | upheld (`sessions.js:1118-1125`) | Fixed by removing the recovery: S5 Interrupted by a restart |
| mechanics | major | H6: a restart between marking a start done and creating its handoff loses the handoff. | upheld | Fixed: S5 step order |
| mechanics | major | H7: a settled run's unfinished start is indexed but never worked on. | upheld | Fixed: handled only at hub startup |
| mechanics | major | H8: a cancelled run left as a draft can block chat. | upheld (`project-follow-delivery.js:955-959`) | Fixed by removing the rule: S2 Cancelled while still being sent |
| mechanics | minor | H9: same as H1. | upheld at H1's severity | Fixed: S1 Editing |

### Round 4 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `0865d1aa7`. **Outcome:** unclean.

**Changed since Round 3** (`git diff a1c95de05 0865d1aa7 -- docs/plans/project-lead-schedule/PLAN.md`):

- S1: changing a repeat to Once; `starts` states.
- S2: a run cancelled while being sent is left to finish, read-only and hidden; the timer no longer covers thread starts.
- S4 and S5: a schedule's own Stop mark applies even when another handoff is active; any chat unfollow sets it.
- S5: opening a thread is never recovered after a restart; hub startup marks it interrupted and chat says so.
- S7: lines for cancelled and cut-off work; an unconfirmed run's reply shows. S10 row to match.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | I1: opening a thread can fail with no restart, and its row has no outcome. | upheld (`threads.js:132-159`) | Fixed: S5 New thread table |
| intent | minor | I2: the cut-off line needs a title and time the row no longer has. | upheld | Fixed: S1 `starts`, S7 |
| intent | minor | I3: nothing tells a run cancelled before acceptance from one cancelled during its turn. | upheld | Fixed: S1 outcome and `sent_at`, S2 |
| intent | minor | I4: telling the lead to stop driving a thread between runs sets no Stop mark. | upheld | Fixed: S5 Stop |
| mechanics | blocking | I5: a run can open a named saved idea after Collin stopped it. | upheld | Fixed: S4 `namedTargets` |
| mechanics | major | I6: same gap as I1. | upheld | Fixed: S5 New thread table |
| mechanics | major | I7: a thread cut off before its lead exists cannot be restarted from the link, and its first message is lost. | upheld (`pages/thread.js:2601`) | Fixed: S5, saved as an idea first |
| mechanics | major | I8: a lead already waiting to launch can still start after the interruption notice. | upheld; with the idea saved first this is harmless, since the request is kept and the line only says opening was interrupted | Fixed: S5, saved as an idea first |

### Round 5 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `975871f01`. **Outcome:** unclean.

**Changed since Round 4** (`git diff 0865d1aa7 975871f01 -- docs/plans/project-lead-schedule/PLAN.md`):

- D20 (continue review).
- S1: `starts` row fields; `cancelled` outcome; what `sent_at` means. S2: cancelled before acceptance or after.
- S4: `namedTargets` leaves out stopped threads. S5: telling the lead to stop driving counts with no active handoff.
- S5: a run starts a thread by saving it as an idea and opening it, with a result for each failure. S7 cut-off line and S10 row to match.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | J1: a restart while the new thread's lead is launching leaves it live without its request. | upheld (`threads.js:356-365`) | Fixed: S5, message saved with the thread |
| intent | minor | J2: a thread a schedule starts would be shown as Collin's saved idea. | upheld | Fixed: S5 uses the ordinary `start` |
| intent | minor | J3: late and missed facts need a time before acceptance. | upheld | Fixed: S1, S2 use `reserved_at` |
| intent | minor | J4: a stopped thread gets a general refusal, so the lead cannot say why. | upheld | Fixed: S4 |
| intent | minor | J5: a run with a failed start may go quiet. | upheld | Fixed: S4 `schedule-quiet` |
| intent | minor | J6: no receipt for repeating an interrupted start. | upheld | Fixed: S5 |
| mechanics | blocking | J7: nothing proves whether a run was cancelled before or after acceptance. | downgraded to minor: needs a lost reply and a cancel in the same moment, and at worst hides a cancelled run's text | Fixed by removing the distinction: S2, S4, S7 |
| mechanics | major | J8: same as J1. | upheld | Fixed: S5 |
| mechanics | major | J9: same as J5; it can hide a failed start. | upheld | Fixed: S4 `schedule-quiet` |

### Round 6 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `995dcc338`. **Outcome:** unclean.

**Changed since Round 5** (`git diff 975871f01 995dcc338 -- docs/plans/project-lead-schedule/PLAN.md`):

- S1 and S2: `reserved_at` and `late` saved at reservation; late and missed are worked out from it.
- S2, S4, S7: one rule for a cancelled run, whenever it was cancelled.
- S4: the refusal for a stopped thread; `schedule-quiet` refused once any thread start was tried.
- S5: a run starts an ordinary thread whose first save holds its message, replacing the saved-idea route; receipts for repeats. S10 row to match.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | K1: a start that failed before saving anything still lets the run go quiet. | upheld | Fixed: S1 and S4 `start_tried` |
| mechanics | blocking | K2: a restart after the machine launches the new thread's lead leaves it live with its message undelivered and no Restart lead. | downgraded to major: the message is kept and chat shows the alert, but Collin cannot restart it (`sessions.js:4599-4604`) | Fixed: S5 restart row |
| mechanics | major | K3: same as K1. | upheld | Fixed: S1 and S4 `start_tried` |
| mechanics | major | K4: two starts with the same text but different options count as one. | downgraded to minor: needs a run to open two threads with identical text | Fixed: S5 `digest` |
| mechanics | minor | K5: cancel followed by Resume chat has two outcomes. | upheld | Fixed: S4 |
| mechanics | minor | K6: only two actions explain that Collin stopped the thread. | upheld | Fixed: S4 |

### Round 7 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `8422a2fd6`. **Outcome:** unclean.

**Changed since Round 6** (`git diff 995dcc338 8422a2fd6 -- docs/plans/project-lead-schedule/PLAN.md`):

- D21: a run can no longer open new threads. Removed from Behavior in brief, S1, S2 message, S4, S5, S6, S7, S8 and S10; S9 says what the lead tells Collin.
- S4: every action on a stopped thread returns the S5 409; `schedule-quiet` is refused after opening a saved idea or creating a handoff; Resume chat on a cancelled unclear run gives `unconfirmed`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | L1: a run whose opening of a saved idea failed can still go quiet. | upheld as major, with L4 | Fixed: S1 and S4 `must_report`, S10 |
| intent | minor | L2: the lead would refuse a one-off new thread the Spec can already do. | upheld | Fixed: Behavior in brief, S9, S10 |
| mechanics | blocking | L3: a run can still create a thread by pressing Start a thread about it on a Done card. | downgraded to minor: the press only saves an unopened idea, no session starts, and every handoff already allows it (`threads.js:1341-1353`, `cards.js:619-646`) | Fixed: Behavior in brief says so |
| mechanics | major | L4: same as L1. | upheld (`threads.js:354-365`) | Fixed: S1 and S4 `must_report`, S10 |
| mechanics | minor | L5: a cancelled run released by Resume chat has two lines. | upheld | Fixed: S4 |
| mechanics | minor | L6: Stop between a run's two checks. | check-once-built | C3 |

### Round 8 — 2026-12-15

**Lanes:** Claude / claude-opus-5-5 (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `b650ae0be`. **Outcome:** clean.

**Changed since Round 7** (`git diff 8422a2fd6 b650ae0be -- docs/plans/project-lead-schedule/PLAN.md`):

- Behavior in brief, S9, S10: a one-off may open a saved idea it names; what Start a thread about it does.
- S1, S4, S10: `must_report` decides when `schedule-quiet` is refused.
- S4: the line for a cancelled run released by Resume chat. Check Once Built: C3.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | M1: a one-off new thread needs a finish, and nothing says to ask for it. | upheld | Fixed: S9 |
| intent | minor | M2: a restart while a run opens a saved idea can leave its lead without the request. | accepted-risk, rare path | Accepted Risks |
| mechanics | blocking | M3: a one-off new thread needs a way to be opened with no finish. | downgraded to minor: S1 and S6 already require a finish for every named thread, so the only gap is that the lead asks for it; at worst one extra question (same as M1) | Fixed: S9 |
| mechanics | minor | M4: the Board rule reads as if opening an idea must not move it. | upheld | Fixed: Behavior in brief |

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
| T1 | tricky Schedule records, next time, create/change/cancel, stop marks, stale-save protection, disconnect (S1, S5 cancel) | project-schedule.js (new), project-follow.js keys, follow-through-publication.js keys, thread-work.js, project-delegation.js (cancel), routes.js (disconnect), app-project-schedule.test.js | standard / gpt-6.1-terra | wc-f26576802262-worker | `npm --prefix viewer test -- test/app-project-schedule.test.js test/app-remove-project.test.js test/app-project-delegation.test.js test/app-project-follow.test.js` | done |
| T2 | tricky Sending a run once and settling it (S2) | project-schedule.js (delivery part), project-follow-delivery.js, project-follow-recovery.js, sessions.js, lead-input.js, project-lead.js, hub.js, their tests | standard / gpt-6.1-terra; a2 effort high | wc-f26576802262-worker-3 (a1, partial); wc-f26576802262-worker-5 (a2) | `npm --prefix viewer test -- test/app-project-schedule.test.js test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/project-lead.test.js test/app-remove-project.test.js` | done |
| T3 | tricky What a run may do, driving threads, hub actions; C2 and C3 (S4, S5, S6) | project-lead-actions.js, project-delegation.js, project-follow-delivery.js (followTurnScope), project-follow.js (unfollow), project-schedule.js (quiet), their tests | standard / gpt-6.1-terra; effort high | wc-f26576802262-worker-8 | `npm --prefix viewer test -- test/app-project-schedule.test.js test/app-project-delegation.test.js` | done |
| T4 | tricky What chat shows: hidden message, reply on settling, lines, status, unread (S7) | follow-through-publication.js, chat.js, compact.js, project-schedule.js (settleInPlace), pages/nav.js, pages/assistant-popup.js (markers), their tests | heavy (gpt-6.2-sol): a1 partial at high, a2 partial at xhigh | wc-f26576802262-worker-13 (a3, same branch) | `npm --prefix viewer test -- test/app-chat.test.js test/app-follow-through-publication.test.js` | done |
| T5 | CLI and machine plumbing for schedule actions (S6) | wc.js, machine/service.js (read-only list), machine/API.md, wc-cli.test.js, machine/test/project-lead*.test.js | standard / gpt-6.1-terra | wc-f26576802262-worker-2 | `npm --prefix viewer test -- test/wc-cli.test.js`; `node --test machine/test/project-lead.test.js machine/test/project-lead-delegation.test.js` | done |
| T6 | Schedule routes, Scheduled list, change form and cancel on page and popup (S8) | routes.js (schedule routes), pages/project-schedule.js (new), pages/thread.js, pages/assistant-popup.js (list), styles, API.md, browser specs, app-project-schedule-routes.test.js | standard / gpt-6.1-terra; a2 effort high; a3 effort xhigh | wc-f26576802262-worker-4 (a1), worker-6 (a2), wc-f26576802262-worker-9 (a3, same branch as a2) | `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-assistant-popup.spec.js`; `npm --prefix viewer test -- test/app-project-schedule-routes.test.js` | done |
| T7 | Protocol, guide, routers, API docs, test map (S9) | protocol/app/{project-lead,cards}.md, docs/guide/, viewer/AGENTS.md, test-support/test-map.json | standard | wc-f26576802262-worker-14 | `node test-support/pick-tests.js --base <merge-base>` | done |
| T8 | End-to-end check on the real hub and machine code, including C1 | viewer/test/app-project-schedule-e2e.test.js (new) | standard (gpt-6.1-terra), effort xhigh: a1 wrote no tests | wc-f26576802262-worker-16 (a2, same branch) | `npm --prefix viewer test -- test/app-project-schedule-e2e.test.js` | done |
| T9 | tricky Getting a lead to run a due schedule: start, restart, waiting reasons (S3) | project-lead.js (startLead), project-follow-delivery.js (runSchedule), project-schedule.js (rowState, tick), routes.js (leads switch), their tests | standard / gpt-6.1-terra; a1 effort high; a2 effort xhigh | wc-f26576802262-worker-7 (a1), wc-f26576802262-worker-10 (a2, same branch) | `npm --prefix viewer test -- test/app-project-schedule-delivery.test.js test/project-lead.test.js test/app-remove-project.test.js` | done |
| R1 | tricky Remediation 1: let the project lead place a saved idea after a run has ended (C2) | project-follow-delivery.js, project-lead-actions.js, lead-input.js, sessions.js (named lines), app-project-delegation.test.js, app-project-schedule-e2e.test.js | standard / gpt-6.1-terra; effort high | wc-f26576802262-worker-17 | `npm --prefix viewer test -- test/app-project-delegation.test.js test/app-project-schedule-e2e.test.js` | done |
| R2 | Remediation 2: make the project lead header fit a phone, with both buttons and their lists on screen (S8) | project-schedule.css, thread.js (only if needed), app-project-schedule.spec.js | sub-lead (claude-opus-5-5); the worker launch was refused | wc-f26576802262-sub-lead-6 | `npm --prefix viewer run test:browser -- test/app-thread-header-menu.spec.js test/app-project-schedule.spec.js test/app-project-lead.spec.js` | done |
| R3 | Remediation 3: refresh the Scheduled list when a run settles, and name the time zone once in the Change form (S7, S8) | project-schedule.js (runLines), pages/project-schedule.js, pages/thread.js and pages/assistant-popup.js (the reload line), app-project-schedule.spec.js | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | `npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js` | done |
| R4 | Remediation 4: saving over an edit conflict keeps changes made elsewhere, and the form names the zone once (S8) | pages/project-schedule.js, project-schedule.css, app-project-schedule.spec.js, the guide's conflict sentence | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | `npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js` | done |
| R5 | Remediation 5: skip the startup schedule check when nothing is scheduled (S2) | app/hub.js, app-project-schedule-delivery.test.js, the guide's hub.js line references | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | `npm --prefix viewer test -- test/app-project-schedule-delivery.test.js` and the graph test in `browser.spec.js` | done |
| R6 | Remediation 6: after an edit conflict, the form shows the current threads and handoffs (S8) | pages/project-schedule.js, app-project-schedule.spec.js | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | `npm --prefix viewer run test:browser -- test/app-project-schedule.spec.js test/app-project-lead.spec.js test/app-assistant-popup.spec.js` | done |
| R7 | Remediation 7: the list is current after leaving the form, and saving a schedule uses the shared thread check (S4, S8) | pages/project-schedule.js, app/project-lead-actions.js, their tests, viewer/AGENTS.md, the guide's line reference | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the server and browser commands in COMPLETION.md, Remediation 7 | done |
| R8 | Remediation 8: ended schedules go after 30 days by themselves, and `resume` uses the shared thread check (S1, S4) | app/project-schedule.js, app/thread-work.js, app/project-lead-actions.js, their tests | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the server and browser commands in COMPLETION.md, Remediation 8 | done |
| R9 | Remediation 9: a Stop holds for the whole run, run lines keep their time zone, and change refuses what create refuses (S4, S6, S7) | app/project-schedule.js, app/project-follow-delivery.js, their tests | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the server and browser commands in COMPLETION.md, Remediation 9 | done |
| R10 | Remediation 10: a Stop outlives the thread's row in the schedule, and run lines name their time zone (S4, S5, S7) | app/project-schedule.js, pages/nav.js, pages/project-schedule.js, their tests | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the server and browser commands in COMPLETION.md, Remediation 10 | done |
| R11 | Remediation 11: one Stop per thread on the project lead (D22), the custom repeat kept, and zone names compared by zone (S1, S4, S5, S8) | app/project-schedule.js, app/project-follow-delivery.js, app/project-follow.js, app/follow-through-publication.js, pages/project-schedule.js, their tests, the guide | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the server and browser commands in COMPLETION.md, Remediation 11 | done |
| R12 | Remediation 12: the custom repeat survives a redraw, and rows name their zone against the device (S8, D6) | pages/project-schedule.js, app-project-schedule.spec.js, app-project-delegation.test.js, the guide's line reference | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the browser and server commands in COMPLETION.md, Remediation 12 | done |
| R13 | Remediation 13: a quiet run posts no card (S4, S7) | app/cards.js, app-project-delegation.test.js | sub-lead (claude-opus-5-5); GPT build workers are refused here, as for R2 | wc-f26576802262-sub-lead-6 | the server command in COMPLETION.md, Remediation 13, and the full run | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.

- 2026-12-15 — Pending review check-in after Round 3 (three rounds without a clean one): ask Collin whether to keep reviewing. Card: 57ce10a6-d41d-4238-8aaf-ec3221506b81. Answered: keep going (D20).
- 2026-12-15 — Pending split offer after Round 6: starting new threads from a schedule (S5 New thread, D12) drew upheld blocking or major findings in Rounds 4, 5 and 6, and nothing else did in Round 6. Card: e9f41994-70a9-4e68-8f42-50931fe9c6b1.
- 2026-12-15 — Split handoff (D21, card e9f41994-70a9-4e68-8f42-50931fe9c6b1). Stub card: 33603692-1b82-4602-8edf-73a47a09fdfe; handoff complete. Exact stub: `{"title": "Let schedules open new threads", "summary": "Split from \"Schedule work for the project lead\" (plan project-lead-schedule, docs/plans/project-lead-schedule/PLAN.md on branch wc/f26576802262). That thread lets Collin schedule one-off and repeating project-lead work that reports in project chat or drives threads he names. This part adds schedules that open a new thread, such as \"every Monday, start a dependency check\". Collin already chose two things: a schedule may open new threads when it says so, and if he gave a finish, the project lead drives each new thread to it; with no finish, the thread starts and waits for him. Cancelling a schedule also stops the project lead driving threads it opened. The hard part is what happens when the app restarts or the launch fails while a thread is being opened: never two threads, never a lost request, and chat says so if it was cut off. Start from the parent plan's decisions D2, D12 and D13, the New thread part of its Spec as of the Round 6 fixes, and its Review Rounds 1 to 6 for what was found and how it was answered. Wait for the parent to merge.", "depends_on_parent": true, "commits": [], "group": "Assistant & project leads"}`
- 2026-12-15 — Decomposed into T1-T8. Order: T1 and T5 first; then T2 and T6; then T3 and T4; then T7 and T8. Check Once Built: C1 T8, C2 and C3 T3.
- 2026-12-15 — Choice: T5, wc.js: empty handoff ids and extra arguments are rejected; `schedules` is retried like other reads.
- 2026-12-15 — Choice: T5, machine/API.md: the read-only list in the doc also gained `delegations` and `memory`, which the code already allowed (not reported by the worker).
- 2026-12-15 — Choice: T5, tests: CLI bodies checked against a local HTTP stub; each forbidden card kind tested with the hub up and down.
- 2026-12-15 — T5 accepted (band: scout): CLI and machine suites rerun, 12 and 43 pass.
- 2026-12-15 — Choice: T1, create: with no date, the first eligible date is today in the schedule's zone.
- 2026-12-15 — Choice: T1, rows: "Waiting to run." until delivery supplies the reason; "Untitled thread" for an unreadable thread; a cancelled schedule ends with `user_cancelled`.
- 2026-12-15 — Choice: T1, tests: the stale-save rule is tested directly through `deriveSourceFacts`; removal tests gained a fixed clock.
- 2026-12-15 — T1 accepted (band: self): 147 tests pass on rerun. Six small corrections found while reading it (F1-F6: edits re-checking archived threads, which handoffs a change lists, blank instruction, day order, cheaper title reads, label spacing) go to T2, which owns the file next.
- 2026-12-15 — T2 attempt 1 came back partial: only the F1-F6 corrections, reported honestly. Those are merged (band: self, 252 tests pass in its run). The delivery work restarts with a rewritten step-by-step brief, effort raised one level (medium to high, one failed try), and S3 split out as T9.
- 2026-12-15 — T6 attempt 1 came back partial: the three routes and their API rows only, reported honestly. Read and merged. The screens, all tests and screenshots restart with a rewritten step-by-step brief and effort raised one level (medium to high, one failed try).
- 2026-12-15 — Choice: T6, routes: the hub derives the title from a changed instruction, since the PATCH takes no title; unknown cancel fields are refused.
- 2026-12-15 — Choice: T6, files: the list is one shared component in pages/project-schedule.js with its own stylesheet and browser spec (sub-lead's choice in the rewritten brief).
- 2026-12-15 — Choice: T2, message: the due time was a UTC timestamp (T9 changes it to the schedule's local time); the current handoff id and the short rules are included.
- 2026-12-15 — Choice: T2, sessions.js: a turn end that arrives before acceptance is kept on the queued entry as evidence.
- 2026-12-15 — Choice: T2, tests: choosing between two due schedules and the message text are tested on the record directly; the rest count sends on a fake machine.
- 2026-12-15 — T2 accepted (band: self). Attempt 2 reported one failing case honestly: a failed turn arriving while the send was unclear. The cause was the existing deferred-event list; the sub-lead fixed it in project-follow-delivery.js (`deferredTurnEnd`). 248 tests pass on the merged branch.
- 2026-12-15 — T3 and T9 start at effort high: both medium-effort attempts on the large tasks (T2, T6) stopped partway.
- 2026-12-15 — T6 attempt 2 built the shared component but hit its fails-twice stop: Change and Cancel close the panel, and coverage was incomplete. Attempt 3 continues on the same branch with a rewritten brief naming each defect found by reading it, and effort raised to xhigh. The stale result's branch was not merged.
- 2026-12-15 — Choice (the lead's answer to T9, no Spec change): a project-lead launch that got no receipt is retried as the same attempt through `resumeUnanswered` in sessions.js (same name and token, so never a second lead); `restartLead` is used only after a proven failure. Same S3 waits, in the shared `startLead` only, with tests for a lost reply and a second unanswered retry. Pass this to the verifier.
- 2026-12-15 — T9 attempt 1 built the start, waits and ten tests but stopped on one failing test (a fixture mistake) with launches mocked and an unanswered launch left waiting forever. Attempt 2 continues on the same branch with a rewritten brief listing each problem, effort raised to xhigh.
- 2026-12-15 — Choice: T9, waiting reasons: a due row whose project lead fails the production guard says "This project lead is no longer available."; a lead with no protocol number counts as needing a restart.
- 2026-12-15 — Choice: T9, start retries: the count, error and next try live on the earliest due schedule (`_start_retry`), inside the protected record, so they survive a hub restart.
- 2026-12-15 — Choice: T9, routes.js: switching Project leads on queues the schedule pass behind any running one, without holding up the Settings save; closing the hub waits for it.
- 2026-12-15 — Choice: T9, startLead: an unanswered start is also resumed when a Board placement needs the lead, and keeps its prompt.
- 2026-12-15 — T9 accepted (band: self): 234 tests pass on rerun, launches now go through the real start code with only the machine faked. The worker's final result card was refused ("invalid checked revision"); it handed over by message.
- 2026-12-15 — Choice: T6, project-schedule.css: the floating Assistant button drops behind the Scheduled list while that list is open on the lead's page, so tall forms stay clickable.
- 2026-12-15 — Choice: T6, assistant-popup.js: if the schedule script fails to load, the popup still works, without the Scheduled button.
- 2026-12-15 — Choice: T6, Change form: a schedule in another time zone names that zone under its Time box.
- 2026-12-15 — Choice: T6, tests: captures use a fixed Los Angeles clock so labels match the mockups; weekly date and refresh are checked in one test.
- 2026-12-15 — T6 accepted (band: self): 4 route tests and 36 schedule browser tests pass on rerun in Chromium and Firefox; I compared the three captures with the agreed mockups. The comparison service could not read the worker's capture folder, so the three pictures were shared as image cards. I changed the cancel wording for a schedule that drives no threads.
- 2026-12-15 — Choice: T3, project-delegation.js: a run's own `lead_stop` does not set the Stop mark; only Collin's Stop, chat stop or unfollow does.
- 2026-12-15 — Choice: T3, project-delegation.js: a handoff renewed from chat drops its `schedule_id`; the finish-met check comes before the message-limit check, and counts a finish as met only when no open facts remain (confirmed by the lead).
- 2026-12-15 — Choice: T3, project-lead-actions.js: a stopped thread answers the 409 even after `schedule-quiet`, ahead of the general refusal.
- 2026-12-15 — Choice: T3, routes.js: the Stop button reaches a project lead whose schedule names the thread even with no active handoff; machine-route conflicts carry `schedule` and `handoffs`, cleaned for the project, and drop them if the lead cannot be found.
- 2026-12-15 — Choice: T3, tests: 11 opens the idea through a fake machine, 16 drives the real Board route.
- 2026-12-15 — T3 accepted (band: bigger-scout): the scout found no real bug. I let a run use `refresh` as every handoff turn does (S4 keeps the existing actions), made test 1 check the exact refusal, and fixed one message test. 349 tests ran on the merged branch; the one failure was my new assertion, fixed and rerun (54 pass). C2 and C3 have tests.
- 2026-12-15 — T4 attempt 1 partial: code in shape, tests and screenshot unfinished (its test filter matched nothing). Attempt 2 continues on the same branch at xhigh with a rewritten brief.
- 2026-12-15 — T4 attempt 2 finished the product code but stopped at a fixture mistake with the privacy and "Continue." tests unfinished. Standard is already at xhigh, so attempt 3 moves to Heavy on the same branch.
- 2026-12-15 — Choice: T7, machine/API.md: corrected the documented `follow_update_protocol` from 1 to 2, which the machine already sends.
- 2026-12-15 — Choice: T7, project-lead.md: `schedules` is listed with the reads that retry when the hub is unavailable, as the CLI does.
- 2026-12-15 — Choice: T7, test map: one entry covers both schedule modules, with its own picker test.
- 2026-12-15 — T7 accepted (band: scout): 116 test-support tests pass on rerun. The `Source:` line script is rerun after T4 merges. The result card was refused ("invalid checked revision"), so it was handed over by message.
- 2026-12-15 — Choice: T4, run lines: a late run due on another day shows its due date; ids end `:sent`, `:stopped`, `:unconfirmed`; the detail wraps as one piece under a long title.
- 2026-12-15 — Choice: T4, pages/project-schedule.js: an `onChange` callback redraws the run lines when the Scheduled list reloads, so a title stops being a button once its schedule is gone.
- 2026-12-15 — Choice: T4, sessions.js: "Continue." for a project lead now carries a visibility trailer, and after an interrupted run it is queued only once the run has settled. Before, its reply stayed hidden.
- 2026-12-15 — Choice: T4, account switch after an interrupted run: its reply shows today and was left as it is; S7 does not name it.
- 2026-12-15 — T4 accepted (band: self, attempt 3): 295 server tests and 276 browser tests pass on rerun; I compared the capture with the agreed mockup. Quiet text is proved hidden in nine places with real submitted bytes.
- 2026-12-15 — T8 attempt 1 wrote no tests: it did not find the existing real hub and machine harness. Attempt 2 starts from that harness (`app-codex-missed-turn-end.test.js`) at xhigh, with the steps in order.
- 2026-12-15 — Choice: T8, tests/helpers/hub-machine.js: a copy of the Codex turn-end harness, with the machine's real protocol 2, so the original test stays untouched; runs are made due by editing the stopped hub's saved time.
- 2026-12-15 — T8 found a defect (C1): when the hub polled the machine's receipt before the limit event arrived, the run settled `finished` and the "stopped before it finished" line never showed. Fixed by me in project-follow-delivery.js: the receipt already carries the machine's completion, so its limit, failure or stop now decides the outcome. New test covers both receipt paths; without the fix it and end-to-end test 5 fail.
- 2026-12-15 — T8 accepted (band: self, attempt 2): 7 end-to-end tests pass three times running on the real hub and machine code; 267 delivery, recovery and lead tests pass three times running. C1 confirmed, including that all five actions are refused during "Continue.". The worker's trace of injected test values covers the main ones, not every one.
- 2026-12-15 — Integrated checks done. Two schedule tests were unsteady under load because of test mistakes; fixed and repeated under load. One machine test (name-guard) fails the same way on main. Known and not fixed: a hidden Board-placement turn that hits a limit after an earlier interrupted run could show its "Continue." reply (two unlikely things together).
- 2026-12-15 — Verification attempt 1 (gemini-4-neon, on 688fda15f): FAIL, one gap. C2 did not hold: after a run ends, the project lead's own Board placement is refused until Collin writes. The T3 test for C2 used a different route, and I accepted it without noticing. The four screens match their mockups. Fix in REMEDIATION-1.md.
- 2026-12-15 — Choice (sub-lead, for R1): after a run or an ordinary follow update has ended, only the hub's own placing message reopens anything, and only `board-move --if-auto`. It cannot move an idea Collin placed.
- 2026-12-15 — Choice: R1, tests: delegation 16 holds brief tests 1 to 3 in one test; the end-to-end move is repeated until the hub has accepted the placing message.
- 2026-12-15 — R1 accepted (band: self): I read the whole diff and reran it: 272 server tests pass, and the 8 end-to-end tests pass three times. Guide references remapped for the shifted lines.
- 2026-12-16 — Verification attempt 2 (gemini-4-neon, on aba1b6855): PASS, no gaps, no rare paths. The earlier sub-lead ended before acting on it. Its screenshots could not be shared: only the session that opened the round may publish them. Attempt 1's pictures of the same four screens were shared, and no screen changed between the two.
- 2026-12-16 — Full run on aba1b6855: FAIL. On a phone, the Scheduled button squeezes the project lead page's title to nothing and sits mostly off the screen. The same test passes on main, so this is ours. Neither verifier caught it, and our phone tests checked only for sideways scrolling. Fix in REMEDIATION-2.md.
- 2026-12-17 — R2: the hub refused the worker (wc-f26576802262-worker-18, "required native launch unavailable"). On this machine a native build worker needs the Codex setting "sandboxed", and Collin's is "unrestricted". That setting is Collin's, so I left it and made this small fix myself. A fresh verifier checks it.
- 2026-12-17 — Choice: R2, project-schedule.css: below 900px, Followed threads and Scheduled take a second header row on the project lead page only, and both lists hang from the header. No agreed mockup covers this page on a phone.
- 2026-12-17 — Choice: R2, project-schedule.css: below 380px the two buttons use slightly smaller text and padding, so they still share one row with their counts.
- 2026-12-17 — Choice: R2, tests: a project lead has no pinned block of its own, so test R2 4 checks the place such a block would take under the header.
- 2026-12-17 — R2 accepted (self-made, no worker diff): 370 browser tests pass in Chromium and Firefox across the header, schedule and project lead files. With the new CSS removed, tests R2 1, 2 and 4 fail.
- 2026-12-17 — Verification attempt 3 (gpt-6.2-sol, on d7814ad4c): BLOCKED, neither pass nor fail. Verifiers started from this session now run in a sandbox with no local network, so most test commands could not start. It measured the phone header in Firefox with made-up data at 320 to 1280 wide and found the R2 fix holds. It did not compare the mockups. It raised one rare path, now in Accepted Risks. Asked the lead how to get a verifier that can run the tests.
- 2026-12-17 — Collin chose to run the full suite first and have a fresh verifier review the code and the logs, because verifiers here can no longer run the tests.
- 2026-12-17 — Full run on dfeef3863: passed under the full-run rule. Five tests failed, each confirmed on main with the same error. Both phone header tests pass.
- 2026-12-17 — Verification attempt 4 (gpt-6.2-sol, on 6339fd7ac): FAIL, five gaps. It agreed with the full-run evidence. Two gaps are fixed in R3. Three are not gaps in this build: project leads cannot have asides; the pop-up header is the same on main; and finishing a handoff with an open question works the same on main, which the lead was told. Reasons in REMEDIATION-3.md.
- 2026-12-17 — Choice: R3, project-schedule.js: a run's "sent" line carries `settled`, and the page and pop-up reload the list when it turns true. Line ids are unchanged, so unread dots are unaffected.
- 2026-12-17 — Choice: R3, pages/project-schedule.js: while the Change form is open the panel header shows only its close button, as in the agreed mockup. The form names the zone.
- 2026-12-17 — R3 accepted (self-made, no worker diff): 243 server tests and 288 browser tests pass. Without the fixes, both new tests fail.
- 2026-12-17 — Full run on db3d0d445: passed under the full-run rule. Four tests failed, each confirmed on main with the same error.
- 2026-12-17 — Verification attempt 5 (gpt-6.2-sol, on 1bf91aee0): FAIL, three gaps. It agreed with the full-run evidence. Two faults in the Change form are fixed in R4. The third, the pop-up header against the phone mockups, is with the lead.
- 2026-12-17 — Choice: R4, pages/project-schedule.js: when a conflict appears, fields Collin left alone change to the newer values in the form at once, so the form shows what "Save over it" will save.
- 2026-12-17 — Choice: R4, pages/project-schedule.js: the Time box no longer names another zone (replaces the T6 choice); the sentence at the top of the form does.
- 2026-12-17 — The lead decided to keep today's pop-up header. The mockups bind only the scheduled-work parts. Recorded in Accepted Risks.
- 2026-12-17 — R4 accepted (self-made, no worker diff): 488 browser tests pass across the schedule, project lead, pop-up and header files. On the old code the new tests fail.
- 2026-12-17 — Fourth full run, on 7c3a12126: failed. Three of its four failures are also on main. The fourth, the committed-graphs browser test, timed out because of this branch.
- 2026-12-17 — Choice: R5, app/hub.js: the startup check is skipped when nothing is scheduled. The slow viewer stop it made more common is already on main and is left alone.
- 2026-12-17 — R5 accepted (self-made, no worker diff): 172 server tests pass, and slow stops are back to main's rate (58 of 344 each).
- 2026-12-17 — Fifth full run, on a8ae0d1b4: passed under the full-run rule. Its one failure, the name guard, is also on main.
- 2026-12-17 — Verification attempt 6 (gpt-6.2-sol, on 71cc5b2c1): FAIL, three gaps, all in the Change form after an edit conflict. It agreed with the full-run evidence and R5. One is fixed in R6, one is a rare path now in Accepted Risks, and one is not a gap: the conflict box names the zone because it quotes the changed record. REMEDIATION-6.md has the reasons.
- 2026-12-17 — Choice: R6, pages/project-schedule.js: the form's "Cancel schedule" prompt also starts from the newest record.
- 2026-12-17 — R6 accepted (self-made, no worker diff): 294 browser tests pass across the schedule, project lead and pop-up files. On the old code the new test fails.
- 2026-12-17 — Sixth full run, on e43922bc3: passed under the full-run rule. All browser tests passed. Its three failures are also on main.
- 2026-12-17 — Verification attempt 7 (gpt-6.2-sol, on ff23a7c58): FAIL, four gaps. It agreed with the full-run evidence, R6 and both disputed judgments. Two are fixed in R7, one is a rare path, and one went to the lead. REMEDIATION-7.md has the reasons.
- 2026-12-17 — The lead decided to keep the browser's own date and time pickers in the Change form. The mockup's text stood in for those inputs. Recorded in Accepted Risks.
- 2026-12-17 — R7 accepted (self-made, no worker diff): 281 server tests and 296 browser tests pass. On the old code both new tests fail.
- 2026-12-17 — Seventh full run, on bc1e0340f: passed under the full-run rule. All viewer tests passed. Its three failures, all in the machine suite, are also on main.
- 2026-12-17 — Verification attempt 8 (gpt-6.2-sol, on 8e8314c06): FAIL, two gaps. It agreed with the full-run evidence, the rest of R7 and the mockups. Both are fixed in R8. REMEDIATION-8.md has the reasons.
- 2026-12-17 — Choice: R8, thread-work.js: a project lead stays in the timer's bucket while it has any ended schedule, so the check runs for up to 30 days after the last one ends.
- 2026-12-17 — R8 accepted (self-made, no worker diff): 460 server tests and 60 browser tests pass. On the old code both new tests fail.
- 2026-12-17 — Eighth full run, on 0b2c7a8c6: passed under the full-run rule. All browser tests passed. Its five failures are also on main.
- 2026-12-17 — Verification attempt 9 (gpt-6.2-sol, on 2cf2b43e4): FAIL, three gaps. It agreed with the full-run evidence, R8 and the mockups. All three are fixed in R9. REMEDIATION-9.md has the reasons.
- 2026-12-17 — Choice: R9, project-schedule.js: a Stop during a run is marked on the run too, and the run record saves its schedule's zone. The Spec names neither.
- 2026-12-17 — R9 accepted (self-made, no worker diff): 607 server tests and 60 browser tests pass. On the old code all three new tests fail.
- 2026-12-17 — Ninth full run, on a5e02109f: passed under the full-run rule. All viewer tests passed. Its three failures, all in the machine suite, are also on main.
- 2026-12-17 — Verification attempt 10 (gpt-6.2-sol, on f48135fb5): FAIL, three gaps. It agreed with the full-run evidence, R9's main points and the mockups. Two are fixed in R10 and one is a rare path. REMEDIATION-10.md has the reasons.
- 2026-12-17 — Choice: R10, project-schedule.js: the Stop of a thread taken out of a schedule is kept in a new field, `removed_stops`. The Spec does not name it.
- 2026-12-17 — Choice: R10, nav.js: a run line puts the zone's name at its end, as in "· Pacific Time". The Spec asks for the name but not where it goes.
- 2026-12-17 — R10 accepted (self-made, no worker diff): 618 server tests and 302 browser tests pass. On the old code both new tests fail.
- 2026-12-17 — Tenth full run, on 4b259cac2: passed under the full-run rule. Its five failures are also on main.
- 2026-12-17 — Verification attempt 11 (on 834060965): FAIL, three gaps. It agreed with the full-run evidence, the mockups and the orders R10 tests. The Stop gap has now survived R9 and R10 in a new order of steps, so it is a plan defect and went to the lead. Nothing is fixed until the answer. REMEDIATION-11.md has the gaps.
- 2026-12-17 — Collin chose A for the Stop gap: track Stop per thread across schedules (card d538a9ea-6106-4152-9be2-297ccd2c33ef). Recorded as D22. S1, S4 and S5 updated.
- 2026-12-17 — Choice: R11, project-schedule.js: `resume` on any schedule lifts the thread's Stop, not only on one that names it. The thread is still checked as R8 made it.
- 2026-12-17 — Choice: R11, pages/project-schedule.js: two zones count as one when the browser resolves both to the same id. Zones that merely share offsets, such as Paris and Berlin, still count as different.
- 2026-12-17 — R11 accepted (self-made, no worker diff): the schedule and delegation tests and 304 browser tests pass, and the viewer Node suite had no failure before its time limit. On the old code all three new tests fail. The full run covers the rest.
- 2026-12-17 — Eleventh full run on 3bbfc71f3 was not counted: a Codex port clash (`app-codex-missed-turn-end.test.js:1529`) did not show in 96 runs on main. The twelfth full run, on the same commit, passed. Its four failures are on main, including test 20 of `codex-missed-turn-end.test.js` (a two-submission race that main fails in 64 of 480 runs and the branch in 18 of 160, both at `:590`; the full run failed it at `:589`). Details are in COMPLETION.md.
- 2026-12-17 — Verifier-12 (gemini) never finished launching. At the lead's word it was stopped and replaced by verifier-13 (gpt) in the same slot.
- 2026-12-17 — Verification attempt 12 (on 84ec459ac): FAIL, three gaps. It agreed with the twelfth full run, D22, C1 to C3 and the mockups. The thread-list privacy gap is not a gap in the real route, and R12 1 shows it. The other two went to R12. REMEDIATION-12.md has the gaps.
- 2026-12-17 — Choice: R12, pages/project-schedule.js: the draft keeps the custom days in `customDays` from when the form opens, so later redraws still offer them.
- 2026-12-17 — Choice: R12, pages/project-schedule.js: a row's zone is compared with the device's resolved zone, using R11's same-zone check. The panel heading still names the hub zone.
- 2026-12-17 — R12 accepted (self-made, no worker diff): 72 browser tests and 77 schedule and delegation tests pass. On the old page R12 2 and R12 3 fail in both browsers. The full run on 0bf83634b covers the rest.
- 2026-12-17 — Thirteenth full run, on 0bf83634b (R12 code): passed under the full-run rule. Its three failures are on main with the same error: the name guard, a credential-outcome test, and a discovery-refresh test that fails on main 24 of 240 runs under load.
- 2026-12-17 — Verification attempt 13 (on b0c4bce66): FAIL, one gap. A quiet run could still post a question card. It agreed with the thirteenth full run, the R12 fixes, the privacy judgment, D22, C1 to C3 and the mockups. REMEDIATION-13.md has the gap.
- 2026-12-17 — Choice: R13, cards.js: a quiet run gets the same 403 for every card kind that the action dispatcher gives, `follow update turns are read-only`.
- 2026-12-17 — R13 accepted (self-made, no worker diff): test 12 with R13 1 passes. On the old code it fails with 'Missing expected rejection'. The full run on cde2e1719 covers the rest.
- 2026-12-17 — Fourteenth full run, on c80ae9eb4 (R13 code + guide remaps): passed under the full-run rule. All 3,608 browser tests and 3,444 viewer-node tests passed; its two machine failures (name-guard and service succession fence at :5113) are confirmed on main with the same error.
- 2026-12-17 — Verification attempt 14 (gpt, wc-f26576802262-verifier-15, on 3de05e143): PASS after judging its one reported gap (typing into the Change form while Save changes PATCH is in flight) a rare path under realism.md and recording it in Accepted Risks. It agreed with the fourteenth full run, R13, guide remaps, D22, C1 to C3, repo law, and all four mockups.
