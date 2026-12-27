---
slug: terminal-free-tools
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-27
---

# Agents without terminals get their tools, and say so when they can't start

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: Split this round into two pull requests?
- **Context:** Tool servers and Windows both change how an agent's tools are prepared at launch. Failed starts and Kimi reports live in the hub's launch and delivery code. `docs/maps/native-start-failures.md` finds that Kimi reports and launch messages can be designed and tested on their own.
- **Options:** split, tools and Windows first; keep as one.
- **Recommendation:** split. Failed starts and Kimi become the next round, before the switch.

### Q2: What happens when an agent cannot start without a terminal?
- **Context:** Today the launch is refused, and nothing takes over (`docs/maps/native-start-failures.md`, sections 2 to 4). Asked only if Q1 keeps this work here.
- **Options:** refuse with a clear fix; try another AI; open a terminal.
- **Recommendation:** open until Q1 is answered.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Whether Codex applies tool server settings when a thread resumes is unproven | Probe before the Spec relies on it | no | |
| W2 | A project server named `wheelchair` collides with Wheelchair's own tools | Settle the rule in the Spec | no | |
| W3 | Nothing owns a terminal-free agent's server settings across resume, stop and restart | Name one owner in the Spec | no | |
| W4 | A Codex mapper's `wheelchair_result` failed twice with only `could not confirm this operation`; the cause is unknown. `connectors/codex/native.js:90` gives that same text for every failure, including a refused or invalid request | Find the cause and give the agent the real reason. Belongs with the cannot-start messages (Q1 decides which round) | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The plan is thorough (card 98021bcf-f305-7a9a-755a-e47366e3cf3f) | Round 4 puts every project on this | user |
| D2 | The idea is confirmed (card 89537535-3acc-8d68-870f-997e18435c3a) | | user |
| D3 | The live thread fe85c7628f70 (splitting large files) was asked about in round 1 and the answer was to keep the plan as it is. It still has no plan | An overlap already asked is not asked again | defaulted |

## Spec

Include an **Owners** list: each new rule or piece of saved state, its one owning file or
module, and its callers, one line each. Write `Owners: none` when there are none.

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands at the lightest test layer that proves each
behavior (extending existing module test files where they fit).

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

At most eight numbered review rounds per round of work. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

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
