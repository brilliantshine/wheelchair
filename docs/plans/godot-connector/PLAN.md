---
slug: godot-connector
status: planning
created: 2026-12-25
---

# Optional Godot connector

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q4: Which module owns the editor lifecycle for two engines?
- **Context:** Open, reuse, identify, close, merge readiness, retirement and archive gates are written for Unity in `machine/lib/win.js`, `win-apps.js`, `win-unity.js` and `win-prompt.js`. Settled by the lead from a design comparison, not asked of Collin unless it changes behavior.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Godot AI only talks to an editor someone else opened | Wheelchair must open, reuse, identify by `--path` and close the session's editor | yes | Promoted to Q3 and D5 |
| W2 | The chosen server was unproven here | Live trial | yes | Passed 2026-12-25, see Log |
| W3 | Built-in matcher needs exact args | Matching a pinned package | no | Settled: `godot-ai` and `attach` are separate args beside `--from godot-ai==X`, so `args_include` works across pins |
| W4 | How the server starts on Windows | Launch form and project variable | no | Settled: `uvx.exe`, same as Unity; no project variable, agents pick by `session_id` |
| W5 | Map left Unity branches, `unity_open` UI text and per-CLI env passing untraced | Trace each one the Spec relies on | no | |
| W6 | Godot AI's `editor_manage` `quit` calls `get_tree().quit()` with no save check in its handler | Keep agents off it: instruction only, or a way to block it | no | |
| W7 | `session_activate` changes the active editor for every connected agent | Agents must pass `session_id` on every call | no | |
| W8 | The very first run on this PC never connected until both editors were reopened; four later cold-start variants connected | What wheelchair or the agent does when an open editor does not appear in the session list | no | |
| W9 | Opening the project adds an autoload to `project.godot` and creates `.uid` files | Setup steps: open once, commit the add-on and those changes, ignore `.godot/` | no | |
| W10 | Telemetry is on by default in both the server and the editor add-on | `--disable-telemetry` on the server entry and `GODOT_AI_DISABLE_TELEMETRY=true` in the opened editor's environment | yes | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode is thorough | Collin's choice | user |
| D2 | No designer or mockups | The visible change is one more row in the existing Browse wheelchair tools list, in its existing style | defaulted |
| D3 | Build on hi-godot/godot-ai, telemetry off | Collin's choice after the first card's questions; live trial passed | user |
| D4 | An unsaved editor pauses the merge or cleanup at Godot's own save prompt; never force-quit, never auto-save | Same as Unity today. The trial confirmed a normal close request leaves a changed editor open with nothing lost | defaulted |
| D5 | Wheelchair opens, reuses and closes the session's Godot | Godot AI has no way to open one, and Unity already works this way | defaulted |
| D6 | Wheelchair searches the usual places for the Godot version the project uses; a saved per-PC location overrides it | Collin's choice | user |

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

### Live trial, 2026-12-25

Windows Godot 4.8 stable (self-contained copy), Godot AI 4.6.3 through Windows `uvx.exe` started from WSL, telemetry off, two copies of a two-node game, two `attach` processes.

- Passed: both editors listed with their own project path and PID; both games run at once; each agent got the screenshot, print output and planted error (file and line) of its own copy; closing one agent left the other working; server start with a warm cache took about 1 s.
- Normal close (`CloseMainWindow`): a clean editor exited; one with an unsaved node stayed open and its scene file was unchanged.
- Shared server: one detached Windows process on ports 8642 and 9500, outliving the agents that started it.
- Unexplained: on the first run (server took 10.9 s to start) neither editor connected in about a minute and a half. Reopening both fixed it. Not reproduced with warm start, cold server, a wiped `.godot`, or wiped Godot settings and server folder.
- Not tried: Mac, Linux, two different Godot AI versions at once, real wheelchair sessions.
