---
slug: project-lead-schedule
status: planning
created: 2026-12-15
---

# Schedule work for the project lead

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q4: Agree the mockups
- **Context:** Where the schedule list lives, how a schedule is changed or cancelled, and how a run looks in chat.
- **Options:** settled on the designer's mockups.
- **Recommendation:** a Scheduled list beside Followed threads.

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
| W3 | The delegation hooks `origin: 'schedule'` and `schedule_id` have no caller | Whether the stored shape fits recurring runs | no | Assigned to the Spec draft (planning assignment 1). |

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

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

### Authority of a scheduled run

- Reads: the project lead's existing read-only actions, including `memory`, and `refresh`.
- Reports in project chat.
- Drives a thread only when the schedule names it, through a delegation with `origin: 'schedule'` and the schedule's id, under that delegation's finish, boundary and Stop.
- Starts a new thread only when the schedule's saved instruction calls for one.
- Cannot archive, change the Board, follow or unfollow on its own, or create, change or cancel schedules. The five Collin-only cards stay Collin-only.

### Due, late and missed runs

- A due run that cannot start (app down, lead busy, stopped or at a usage limit) stays due and starts once, as soon as it can. It is marked late with its original time.
- Missed repeats of one schedule collapse into a single late run. The next time is worked out from the pattern, not from when the late run happened.
- A due run waits behind the current turn and messages already queued.

### What Collin sees after a run

- Something to report: the scheduled-run line (schedule name, time, "late" with the original time when it applies), then the project lead's normal visible reply.
- Nothing to report: only that line, ending "nothing new". It does not count as unread.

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

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

At most eight numbered rounds per thread. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — <date>

**Lanes:** <family / model>; <family / model>; cross-family: <yes|no>.

**Input:** `<spec-revision>`. **State:** reserved.
<!-- Replace **State:** reserved with **Outcome:** clean | unclean on triage, or **State:** abandoned if discarded. -->

Written for every round, including one where the table below stays empty. The table gets a row
per finding, so a clean round would otherwise leave no record of which gate ran — which is the
round where knowing it matters most.

<!-- Before any round has completed: whole Spec in scope. After a completed round: list what changed since the last completed round's Input (saved before/after Spec reference or explicit diff, including changes in abandoned briefs and after-approval edits; for legacy plans without recorded refs, an explicit changed-sections diff from saved history). -->

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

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
