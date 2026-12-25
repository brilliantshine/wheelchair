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

### Q1: Which Godot tool does the entry add?
- **Context:** Unity has one obvious server; Godot has many. Each session works in its own copy, so two editors are open at once.
- **Options:** hi-godot/godot-ai (MIT, about 4.3k stars, pushed 2026-12-25, Godot 4.7+; one shared server for same-version editors, agents pick theirs by `session_id`, like Unity's instance selection; telemetry on by default with a documented opt-out); gdharness (MIT, free port per project, checks project and PID; Godot 4.7+, 3 months old, mostly one author); satelliteoflove/godot-mcp (MIT, Godot 4.5+, a port per open copy that wheelchair would assign). Coding-Solo/godot-mcp dropped: no commits since 2026-04, no screenshots listed.
- **Official server:** none found from Godot (searched 2026-12-25; no MCP repo in the godotengine GitHub org).
- **Recommendation:** hi-godot/godot-ai, telemetry off, after a live trial with two copies on Windows Godot 4.8; gdharness if the trial fails. Found after the first card for this question, which Collin answered with questions, not a choice.

### Q2: What happens to unsaved work when a session's Godot has to close?
- **Context:** gdharness's own `quit_editor` saves every open scene and then quits; it checks scenes, not every unsaved script or resource (MAP.md). Unity's path asks for a normal quit and pauses at the save prompt.
- **Options:** pause at the save prompt as Unity does; save automatically then close.
- **Recommendation:** pause, as Unity does.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | If gdharness is chosen: it launches the editor outside its process tree, so it outlives the server and session | Wheelchair must find that editor by project path and close it before final sync, merge and copy retirement | yes (draft) | |
| W2 | The chosen server is unproven here | Live trial: two copies, two servers, Godot 4.8, server started from WSL | with Q1 | |
| W3 | Built-in matcher needs exact args; a pinned `gdharness@x.y.z` stops matching when the pin moves | Matcher rule for a versioned package | no | |
| W4 | Nothing sets `GDHARNESS_PROJECT`; `npx.cmd` is not wrapped by the ready-file proxy | Launch form (`cmd.exe /c` or node.exe) and where the variable is set | no | |
| W5 | Map left Unity branches, `unity_open` UI text and per-CLI env passing untraced | Trace each one the Spec relies on | no | |
| W6 | godot-ai was not in the map | Read its source: launch form, editor open/close, saving on quit, files written, shared server lifetime, telemetry switch | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode is thorough | Collin's choice | user |
| D2 | No designer or mockups | The visible change is one more row in the existing Browse wheelchair tools list, in its existing style | defaulted |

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
