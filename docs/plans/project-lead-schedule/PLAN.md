---
slug: project-lead-schedule
status: ready-for-review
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
| W3 | The delegation hooks `origin: 'schedule'` and `schedule_id` have no caller | Whether the stored shape fits recurring runs | no | Settled in S5: the shape fits; S5 sets the rules around it. |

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

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

### Behavior in brief

- A scheduled run reports in project chat, drives only threads its schedule names, and starts a new thread only when its schedule allows it (D2), driving that thread too when the schedule gives a finish for it (D12). It cannot archive, change the Board, change follows, or create, change or cancel schedules.
- A missed run happens once, late, and says so. Missed repeats collapse into one (D3). A due run waits behind the current turn and queued messages (D4).
- A run with news gets its line and a normal reply. A run without news leaves only its line and is not unread (D5).

Paths below are under `viewer/app/` unless shown.

### S1. Record and lifecycle (`project-schedule.js`)

On the project-lead thread, `_project_schedules[schedule_id]`:

```js
{ schedule_id, revision,              // uuid; new on every change
  status: 'active'|'finished'|'cancelled', end_reason,
  title,                              // one line, <= 80
  instruction,                        // <= 2000; what Collin asked for
  days: null | [0..6],                // null = once; 0 = Sunday
  date, time, zone,                   // 'YYYY-MM-DD' (once: the day; repeat: first eligible day), 'HH:MM', IANA name
  next_at,                            // UTC ISO, or null
  threads: [{ thread_id, target_finish, target_finish_label, boundary_note }],  // <= 5
  start_threads: 0..3,                // new threads one run may start; default 0
  start_finish: null | { target_finish, target_finish_label, boundary_note },  // finish for started threads (D12)
  agreed_at,                          // set on create and when chat changes `threads` or `start_finish`
  created_at, updated_at }
```

`_project_schedule_runs[run_id]`:

```js
{ run_id, schedule_id, title, due_at, state: 'queued'|'sent'|'settled',
  session, submit_id, sent_at, late, missed, threads, start_finish, starts_left, started: [],
  quiet, cancelled_at, outcome: null|'finished'|'interrupted'|'unconfirmed', settled_at }
```

- Keep every open run and the last 100 settled ones. Keep ended schedules for 30 days.
- At most 20 active schedules per project, and one open run per project. Other due schedules wait in `due_at` order.
- Add both keys to `PRIVATE_KEYS` and `protectDestinationState` in `project-follow.js:10,231` and to `follow-through-publication.js:15`. Save through `authorizeFollowWrite`, so a stale save cannot restore or erase them.
- Lifecycle: `active` until cancelled; a one-off becomes `finished` when its run settles.

**Repeats.** Once, or a set of weekdays at one time. That covers every day, every weekday and weekly with one calculation. Hourly and monthly are left out: `IDEA.md` rules out timed checks replacing thread updates, and nothing in it needs monthly. Runs of one schedule are therefore about a day apart, so there is no minimum-spacing setting. Twice a day is two schedules.

**Next time.** `nextAt(schedule, after)` is pure and uses `Intl.DateTimeFormat` with `zone`; no library.

- Take the first matching local date at or after `date` whose instant is later than `after`.
- If a local time occurs twice, use the first. If it does not exist, step forward a minute at a time to the next valid one.
- `zone` defaults to `Intl.DateTimeFormat().resolvedOptions().timeZone` on the hub. Refuse an unknown zone or a one-off in the past (400).
- All clock reads use `hub.now()` (`hub.js:29`).

### S2. Claiming and running once

A 15-second hub timer (`scheduleTimer`, started and cleared like `archiveTimer`) runs `tick(hub)` over a new `project_schedule` bucket in `thread-work.js`: project leads with an active `next_at` or an open run. It also runs at startup and when Project leads is switched on. Under the thread lock, per thread:

1. **Settle** an open run if S4 says it ended.
2. **Check** `projectLead.guard` and `isOn`. If refused, stop; the schedule stays due.
3. **Claim** the earliest `next_at <= now` when no run is open and the lead is live. Create the run as `queued` and append `{source:'schedule', run_id, text: title}` to the lead's queue **in the same save**. `next_at` does not move yet.
4. **Dispatch** is the point of no return. Both submit paths (`sessions.js:1703`, `sessions.js:2541`) call `project-schedule.prepare(thread, target, entry)` where they build the text. It records `sent`, `session`, `submit_id`, `sent_at`, `late`, `missed` and the authority snapshot, and moves `next_at` to the first time after now (null for once). That is the save already made before the machine call.

**Run message.** The hidden text `prepare` builds holds a `[wc:from app]` scheduled-run marker with the run id, the title and due time (and late or missed facts), the saved instruction, each named thread with its finish and boundary, the starts allowed with their finish, and the S4 rules in short, including `schedule-quiet`. The instruction is Collin's own request; text the run reads elsewhere is information, as in chat.

| Crash point | Result |
|---|---|
| Before the claim is saved | Still due; claimed at the next tick |
| Claimed, not dispatched | The entry is saved and the normal 5-second queue retry sends it. If the entry is gone, drop the run; the schedule is still due |
| Dispatch saved, reply lost | The receipt lookup decides: accepted, or finalized unsent and resent under the same `run_id` |
| Accepted, turn not ended | S4 settles it from session state after restart |

- **Late** means sent 5 minutes or more after `due_at`. `missed` counts the pattern's times between `due_at` and `sent_at`. Because `next_at` is recomputed at dispatch, a run that waited three days counts as one (D3).
- **When delivery cannot be proven**, the run is not repeated. If the receipt is still unresolved after its session has ended, or 10 minutes after `sent_at` on an idle live lead, settle it as `unconfirmed`, remove the entry so chat is not blocked, and show the line in S7. A repeating schedule carries on. A one-off finishes, and Collin can ask again.
- **Legacy submits.** Pi leads do not use enrolled input (`connectors/pi/manifest.js:22`, `lead-input.js:52`). For `source: 'schedule'`, `reconcileLegacySubmit` must not clear an `unknown` submission for resend; use the branch private-secret notices already take (`lead-recovery.js:451`).
- `filterDeliveryHead` (`sessions.js:2205`) drops an undispatched entry whose run is gone.

### S3. Getting a lead to run it

| State at the due time | Behavior |
|---|---|
| No lead yet, or the last one ended or stopped | Start or silently restart it, then claim once live. Extract the start half of `requestAutoGroup` (`project-lead.js:411-427`) as `startLead(hub, thread)` and use it in both. On failure keep the schedule due, record the error for the row, and retry after 1, 5, then every 15 minutes |
| `stop_pending`, or an uncertain follow update needing **Resume chat** | Wait; stays due |
| Lead busy, or messages queued | Claim and wait in line (D4) |
| Usage limit before dispatch | The queue gate holds it |
| Usage limit during the run | The run stays open; the existing "Continue." resumes it with the same authority |
| Project leads off | Stays due; runs late once switched on |
| Project disconnected | In `removeProject`, beside `retireLeadQueue`, mark active schedules `cancelled` (`project_disconnected`). The new generation makes the old thread ineligible even if that save is missed |
| Live lead started before this feature | Works: the run message carries its own rules and the hub enforces them |
| Machine service older than this feature | Due runs work. Create, change and cancel from chat are refused with "update the machine service to change schedules from chat"; the screen still works |

### S4. Turn scope and settling

`followTurnScope` (`project-follow-delivery.js:257`) keeps its follow-update rules first. Where it would return `{fenced:false}`, it asks `project-schedule.openRun(thread, sessionName)`: a `sent` run on that session that is not settled. A queue entry marked `unsent` or `no_effect` does not count. If found, return `{fenced:true, mode:'scheduled', run}`. `prepare` also calls `clearTurnAuthority`, because an ended follow update otherwise stays fenced until Collin's next message (`project-follow-delivery.js:250`).

Allowed in `scheduled` mode; everything else keeps the read-only refusal:

- The existing read-only actions, `schedules`, `refresh` and `schedule-quiet`.
- `question`, `needs`, `resolve` and `retract` cards.
- `open-stub` and `delegate` on a thread in the run's `threads`.
- `message`, `press`, `dismiss`, `restart`, `retry-delivery`, `edit-stub`, `verification` and `stop-delegation` on such a thread, or on a thread in the run's `started`, only while its active delegation has this `schedule_id`. The `plan_ready` Start building refusal and the five Collin-only cards are unchanged.
- `start` while `starts_left > 0`. Under the lock, reduce `starts_left` before creating the thread and then record its id. Give the count back only if creation throws before a thread exists.

The named threads are the saved `threads` list, checked with `policy.target` when saved and again when used. The instruction text never grants access. Helper starts stay blocked, because a helper's report would arrive in a later, unfenced turn.

**Cancel or change during a run.** Cancel sets `cancelled_at`, and the scope becomes read-only at the next action; actions already accepted are not undone. The turn can still reply. A change applies from the next run. Either one drops a run that is queued but not dispatched.

**Settling** runs in the turn-end event before the next delivery (`sessions.js:3868`) and in `tick`.

- `finished`: the turn ended with no limit, switch, recovery, completion hold or queued "Continue." outstanding.
- `interrupted`: the turn failed or was stopped, or the session is no longer live. It is not repeated.

`status()` reports an open `sent` run with `blocks_send_now: true`, so a message Collin sends waits for the next turn instead of joining a fenced one.

### S5. Driving a thread (settles W3)

The stored shape fits recurring runs: one delegation per thread, tagged with `schedule_id`. The rules around it do not, because `delegate()` overwrites an active record and resets its limits. During a run, `delegate <thread>` takes the finish and boundary from the schedule, refuses caller-supplied ones, and passes `origin:'schedule'` and `schedule_id`. In `project-delegation.js`, for that origin:

| Case | Rule |
|---|---|
| Finish already met | Return `already_satisfied: true` and save nothing. Remove the `finish_already_met` pending fact (`project-delegation.js:370`): the run is told directly, and the fact would add a hidden turn after every repeat |
| Active from chat or another schedule | 409 "already being driven"; leave that agreement alone |
| Active from this schedule | Keep the delegation id and activation time; update the finish and boundary; do **not** reset `budget_reset_at` |
| Message-limit pause newer than Collin's last message | 409, and do not clear `peer_pauses`. Otherwise a repeat would lift the 20-message limit without him |
| Collin pressed Stop after `agreed_at` | 409 "Collin stopped this handoff" until he agrees again in chat |

- A chat `delegate` on the same thread takes over and clears `schedule_id`, as it does today.
- After the run, follow updates drive the handoff as they do now.
- **Started threads (D12).** When the run's `start_finish` is set, the hub's `start` action itself activates the delegation on the new thread, with that finish and boundary, `origin:'schedule'` and the `schedule_id`, right after the thread is created. It does not rely on the lead to ask. The receipt adds `delegation`, or `delegation_error` if activation failed; the thread is kept, no start is given back, and the lead tells Collin. The run may act on a thread in `started` under the same active-delegation rule as a named one. With no `start_finish`, a started thread is not driven and the run may not act on it further.
- **Cancelling stops every active handoff with that `schedule_id`** (`user_stop`), named or started, in the same save (D13). A handoff Collin has since taken over in chat has no `schedule_id` and continues.

### S6. Actions (`wc.js project-lead …`)

| Action | Input | Receipt |
|---|---|---|
| `schedules` | none | `{ok, zone, schedules:[…]}` |
| `schedule-create <json-file>` | `title, instruction, days?, date?, time, zone?, threads?, start_threads?, start_finish?` | `{ok, schedule}` |
| `schedule-change <id> <json-file>` | `revision` and any of those fields | `{ok, schedule}`, or 409 with the current one |
| `schedule-cancel <id>` | none | `{ok, already_cancelled, stopped_handoffs:[…]}` |
| `schedule-quiet` | none; only inside a run | `{ok}` |

- `schedule` includes `next_at` and `next_local` (for example "Wed, Dec 16, 9:00 AM"), so the lead confirms the hub's calculation and not its own.
- Validate finishes with `normalizeTarget`. `start_finish` requires `start_threads` of at least 1. Refuse unknown keys, special, archived or out-of-project threads, and text that `containsCredential` matches.
- **Collin's own turn only.** Create, change and cancel require positive proof, not just "not fenced", because auto-group, helper-report and "Continue." turns are unfenced. Split the turn checks in `project-memory-proof.js` from its text match as `userTurnProof`. The machine attaches its `_memory_turn` proof for these three actions as well as `memory-correct` (`machine/service.js:8288`). A typed message or a question card Collin answered qualifies; a relayed assistant message does not.
- `schedule-quiet` is refused once the run has started a thread or begun a handoff.

### S7. What chat shows

- `prepare` adds a follow-through trailer with `show: 'replies'`, which hides the run message and shows the reply (`hub-common.js:283`). Add `schedule` to `internalEntry`, so it never appears as a queued or sent message from Collin.
- Each dispatched run gives one notice, `kind:'scheduled_run'`, at `sent_at`. Build it from the run record in `gatherDependencies` beside `_project_lead_notices`, and recognise it where `delegation_finished` is special-cased (`compact.js:47,76`, `pages/nav.js:19`).

| Case | Line | Unread dot |
|---|---|---|
| Normal | Scheduled: *title* · Today at 9:00 AM, then the reply | From the reply |
| Late | … · Today at 10:32 AM, late (due 9:00 AM), plus "2 repeats missed" when `missed` is above 0 | From the reply |
| `schedule-quiet` used | … · nothing new. The turn is hidden by narrowing its trailer to `private` | No |
| Never declared | The line and whatever the lead wrote. No text means just the line | Only if there is text |
| Interrupted | … · stopped before it finished | Yes |
| Unconfirmed | … · couldn't confirm it ran; not repeated | Yes |

The pop-up dot counts assistant text and cards, not notices (`pages/assistant-popup.js:399-417`), so only the last two rows need a new rule there.

### Mockups (agreed, D11)

| Path | Screen / state | Size |
|------|----------------|------|
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-desktop-v2.html` | Project lead page, schedule list open | 1280x800 |
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-popup-phone-v2.html` | Popup, schedule list open | 390x844 |
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-change-phone-v2.html` | Changing a schedule | 390x844 |
| `docs/plans/project-lead-schedule/artifacts/mockup-scheduled-run-phone-v3.html` | Late run and quiet run in chat | 390x844 |

### S8. Routes and screens

- `GET /threads/:id/project-lead-schedules` returns `{zone, schedules}`. Each row adds thread titles, `state` (`scheduled`, `waiting`, `running`) and any start error.
- `PATCH …/project-lead-schedules/:sid` takes `{revision, instruction?, days?, date?, time?}`.
- `POST …/project-lead-schedules/:sid/cancel` is idempotent.
- All three use the same guards as `project-lead-follows` (`routes.js:1577`).

Screen behavior:

- The **Scheduled** button sits beside **Followed threads** on the full page and in the pop-up, with a count. It loads like that list and reloads when a new run line appears. Opening one list closes the other.
- The form edits what to do, Repeats (Once, Every day, Every weekday, Every week on the chosen day, plus a custom set made in chat), date and time. Threads, finishes and new-thread allowance are read-only there, with "Ask the project lead to change this".
- If the instruction changes, the title becomes its first line, cut to 80 characters.
- **Edit conflict.** A stale `revision` returns 409 with the current record. Keep what Collin typed, show "This changed since you opened it" with the new values, and let him save over it or discard. Cancel needs no revision.
- Cancel asks once, inline. If the schedule has active handoffs, it names the threads the project lead will stop driving.
- Times show in the schedule's zone. The header says "Local time" when the device matches, and otherwise names the zone (D6).

### S9. Documents

- `protocol/app/project-lead.md`: a "Scheduled work" section and five action rows. Confirm in plain words using `next_local`; ask when the time, finish or thread is unclear; list `schedules` before retrying after "hub unavailable"; in a run, look up memory, do only what the instruction says, and use `schedule-quiet` when there is nothing to say. Extend "Speak only in reply" and the list of hidden app requests.
- `docs/guide/assistant-and-project-lead.md` and its index: how to schedule work, what a run may do, what happens when one is missed, and how to change or cancel. Fix `Source:` lines that move.
- `viewer/AGENTS.md`, `viewer/app/API.md`, `machine/API.md`, and `test-support/test-map.json` if the picker does not select the new test.

### S10. Tests

| Items | Command | Must prove |
|---|---|---|
| S1 | `npm --prefix viewer test -- test/app-project-schedule.test.js` (new) | Next time for once, weekdays and a custom set; skipped and repeated hours in `America/New_York`; a stale save cannot erase a schedule |
| S2-S3 | same file | A new Hub on the same state directory at each crash point sends once; three missed days give one late run; unconfirmed is not resent and chat continues; no lead, start failure, leads off then on, disconnect |
| S4-S5 | same file, and `test/app-project-delegation.test.js` | Each refused action; start limit; a started thread driven with `start_finish`, left alone without it, and kept when activation fails; cancel mid-run revokes; every S5 row; replace the old `finish_already_met` assertions |
| S2, S4 regressions | `npm --prefix viewer test -- test/app-project-follow-delivery.test.js test/app-project-follow-recovery.test.js test/project-lead.test.js test/app-remove-project.test.js` | Follow updates, auto-group and disconnect unchanged |
| S6 | `npm --prefix viewer test -- test/wc-cli.test.js test/project-memory-proof.test.js test/project-lead-memory.test.js` and `node --test machine/test/project-lead.test.js` | Parsing; forged proof stripped; an app turn, follow turn and scheduled run cannot write schedules |
| S7-S8 | `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-assistant-popup.spec.js` | List, form, conflict, cancel, each S7 line, and the dot |

A Mermaid diagram of the flow belongs here, added by Stage 2 at approval — not while the
Spec is still churning. See `protocol/diagrams.md`.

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
| A background command left by a finished run could act later with chat authority | Rare path: needs an agent to leave a detached process that later calls project-lead actions | planning |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | A usage limit interrupts a run and "Continue." resumes it. Expected: the same authority applies, its reply shows, and `schedule-quiet` hides the resumed turn as well | planning |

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
| intent | blocking | F1: a run cannot act on a named thread already driven under another active agreement; repeats and twice-a-day schedules hit the same 409. | upheld (S5 409 rows; mockup shows exactly this case) | pending |
| intent | major | F2: no rule for `next_at` when a schedule is edited while a run is already due; an edit can skip the owed run. | upheld | pending |
| intent | minor | F3: a cancel asked for in chat does not name affected handoffs first. | upheld | pending |
| intent | minor | F4: the run line's title is a link in the mockup with no stated destination. | upheld | pending |
| mechanics | blocking | F5: settlement does not prove the scheduled submit itself was accepted and ended; a restart can mistake the previous turn's end for the run's. | upheld (S2/S4 use session state only) | pending |
| mechanics | blocking | F6: a proven-unsent retry has no transition for the run, its binding, or a cancel or change received in between. | upheld (`lead-input.js:962-969,1025-1030` clears the entry, not the run) | pending |
| mechanics | blocking | F7: on the unpinned legacy (Pi) path an ambiguous run can be sent again. | upheld (`sessions.js:2470-2498` pins only follow updates and enrollable leads) | pending |
| mechanics | blocking | F8: the ten-minute timeout lifts the fence while the machine may still own the input. | upheld | pending |
| mechanics | blocking | F9: the machine fence does not know scheduled turns, so a `file` or `image` card can be spooled and published after the run. | upheld (`machine/service.js:8108-8118,8162-8169`); permission bypass, always fixed | pending |
| mechanics | blocking | F10: an older machine forwards a caller-supplied turn proof for the new actions unchanged. | upheld (`machine/service.js:8288` strips it only for `memory-correct`); always fixed | pending |
| mechanics | major | F11: settling an old one-off run can finish the occurrence Collin rescheduled meanwhile. | upheld | pending |
| mechanics | major | F12: Stop evidence is lost when another schedule's delegation replaces the stopped record. | upheld (`project-delegation.js:292-326`) | pending |
| mechanics | major | F13: a restart between creating a thread and recording it leaves a thread with no run and no handoff. | upheld; a plain restart is normal use | pending |
| mechanics | major | F14: the reused proof refuses valid chat commands on Pi. | upheld (`project-memory-proof.js:21-25` needs a legacy hold) | pending |
| mechanics | major | F15: the API cannot name every handoff a cancel will stop, or notice one added while the prompt is open. | upheld (D13) | pending |
| mechanics | major | F16: an interrupted or unconfirmed line keeps its old time, so it may never count as unread. | upheld (`assistant-popup.js:399-426`) | pending |
| mechanics | minor | F17: the CLI refuses `delegate` without `--finish`. | upheld (`wc.js:222`) | pending |
| mechanics | minor | F18: a run can declare itself quiet and then start a thread or handoff. | upheld | pending |
| mechanics | minor | F19: no integrated check of real transcript publication for hidden prompts and quiet replies. | upheld | pending |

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
