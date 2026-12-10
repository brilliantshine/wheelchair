---
slug: message-delivery-rethink
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-10
---

# Messages to agents never stall on a wrong "still working"

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None open; the remaining Spec detail is being drafted.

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

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

A Mermaid diagram of the flow belongs here, added by Stage 2 at approval — not while the
Spec is still churning. See `protocol/diagrams.md`.

### S1. Idle backstop (Decision 1)

The turn-end signal stays the fast path for delivering queued messages. When the hub
believes a live, ready session is mid-turn and it has queued messages, the hub also checks
for activity independent of hooks. If the session shows no activity for 5 minutes (Decision 3), the hub treats the turn as ended and delivers as if the signal had arrived. This
applies to every role and every CLI. Ordinary messages are never typed in mid-turn; the
user's Send now keeps its current behaviour. Activity sources, holds that still block
delivery, and exact-once rules: to be specified.

### S2. A message that never becomes a turn (Decision 2)

After typing a message in, the hub needs evidence the CLI started on it (to be specified
per CLI). Without that evidence within a set time, the message is not counted as
delivered: it goes back to the head of the queue and is typed in once more. If the second
try also shows no start, it is not retried again; the sending agent gets a message and the
user gets a `needs` card saying that agent is not picking up messages. Neither try may
cause the agent to receive the message twice.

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
