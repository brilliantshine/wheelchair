---
slug: terminal-free-starts
status: planning
created: 2026-12-27
---

# When an agent without a terminal cannot start

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None open.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | A new thread whose first lead fails is saved without the user's first message, and the form does not link to it | Decide in the Spec what the thread shows and where the message goes | no | Open |
| W2 | The Ready check and Settings do not know the minimum program versions for starting without a terminal | One owner for the minimums | no | Open |
| W3 | `wheelchair_disposition` hides even a definite refusal, which this lead hit on 2026-12-27 | Pass the reason on safely | no | Open |
| W4 | An ordinary helper or worker that is refused leaves the user no message anywhere; only its starter hears | One card, not one per helper | no | Open |
| W5 | A start whose outcome is unknown may have started an agent. It must be reconciled or retired before another try | State it as a hard rule in the Spec | no | Open |
| W6 | Model faults, dead runners and missing role receipts are different failures from a missing, old or signed-out program | Decide which ones try again | no | Open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The plan is thorough (card 77f03a35-95c7-28e9-b589-c568f6c4d287) | This is the safety net before every project switches over | user |
| D2 | No designer is used unless a decision adds a new screen (planned visible parts are messages and buttons on existing cards) | The look is already set | defaulted |
| D3 | When an agent cannot start without a terminal, Wheelchair tries the next AI in the user's order for that kind of agent and notes what it skipped and why. When none can start, the user gets one card saying what to fix. No terminal is opened as a fallback (card 1bfeba8b-a547-6ee1-9d9c-4444845076c5) | Work keeps moving, and it also covers a missing or signed-out program | user |
| D4 | The card lets the user fix it: Update for an old program Wheelchair can update, once that AI's agents are idle, then the start is tried again; for a sign-in or a program the user installed, words saying what to do and Try again. Nothing is updated without the press, apart from today's daily updates (card 73f4d0e8-18f2-6ccb-3f88-3f2e755488f5) | One tap, and nothing changes unasked | user |
| D5 | Keep this a small safety net that reuses the existing AI orders, update job and cards. Failed starts should be uncommon, since Wheelchair already updates its own programs daily | Collin asked why a start would fail at all; most causes also stop a terminal | defaulted |
| D6 | When a new thread's first lead cannot start, the thread keeps the user's first message and delivers it once a lead starts | Losing it would lose the user's work | defaulted |

## Evidence

Checked at `6679d1135` by research and a probe, beyond MAP.md. Line numbers are from that commit.

- **Proves nothing started:** a machine 422 for the program version or configuration comes before the launch is reserved (`machine/lib/native/lead.js:548-556`), as do pre-admission 4xx refusals. No status, a 5xx, a runner that never became idle and a missing role receipt prove nothing (`viewer/app/sessions.js:730-795,1416-1459`).
- **Choosing an AI:** `viewer/app/balancer.js:43-69,201-331` holds the orders, pins and reviewer family rules. The only existing second try is after a failed Codex preflight, before the launch request (`viewer/app/sessions.js:948-977`).
- **Terminals:** a child of a parent whose `native_runtime.required` is true cannot be a terminal (`machine/lib/native/selection.js:289-330`).
- **What agents see:** Claude, Antigravity and Kimi get `Wheelchair tool unavailable` for every thrown failure (`machine/lib/native/tool-client.js:35-40`, after `runner.js:246-256` flattens it). Codex gets its own fixed text (`connectors/codex/native.js:78-92`). Many 4xx refusals already return as `{ok:false,status:"refused",reason}`; `wheelchair_disposition` and local validation do not (`machine/lib/native/tools.js:769-836`).
- **Kimi:** version 2.11.0 answers `initialize` with `_meta.steering.supported: true` (probed 2026-12-27, no prompt sent). `_session/steering` returns `injected` or `promptRequired`/`noRunningTurn`. A lost reply may still have been injected, so it must never be resent blindly.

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
