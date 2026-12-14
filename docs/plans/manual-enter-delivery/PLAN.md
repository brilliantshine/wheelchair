---
slug: manual-enter-delivery
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-14
---

# Stop agents waiting on manual Enter

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: When the app cannot read the input box exactly, may it press Enter on its own paste?
- **Context:** MAP.md §3: non-lead delivery (message-start/v1) withholds Enter unless the box text matches exactly (`machine/lib/message-start.js:66-69`); multiline+wrap, `…` truncation and slow echo all fail, and a withheld Enter is never retried automatically (`viewer/app/message-start.js:157-161`). The lead path already presses Enter on a fresh paste when the box was empty before and shows something after (`machine/lib/lead-input.js:1123`). agent-messages-stuck Decision 5 (defaulted) kept the stricter rule.
- **Options:** A. keep exact matching, fix each provider's box reader, add retries. B. own-paste proof: box empty and focused before; paste landed (stable across two reads); nothing else typed since (same pane, unchanged browser typing stamp, tmux key check); visible text contains nothing foreign (whitespace-insensitive, ignoring `…` and paste chips); then Enter and confirm the start from the transcript; automatic Enter-only continuation and re-paste recovery.
- **Recommendation:** B (planning draft 63462f1e). A breaks again with each CLI redraw and can never read a truncated box.

### Q3: What counts as live acceptance on hearth?
- **Context:** IDEA "What good looks like" asks for a live end-to-end check across providers and roles in use.
- **Options:** to be drafted.
- **Recommendation:** to be drafted.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode: thorough | Collin picked Thorough on the mode card | user |
| 2 | This thread's agents do not rely on app delivery; lead and sub-lead watch terminals and files and submit stuck messages by hand | Collin: "assume that delivery does not work in the app for this. work around the app." | user |
| 3 | Fold in six related threads: Recover terminal message delivery (75dcf02f0dab), Recover a held lead draft safely (50b0f92be9d2), Recover browser terminal draft submission (1acc3b1193ae), Recover uncertain chat after terminal typing (844981eb7e2b), Fix Antigravity's early handoff to queued messages (e7943105068a), Fix stalled follow-up messages to idle designer (27ee29b777e4). Kept separate: Pi enrollment (7dd35715a979), Codex first hook (f5146889cb1a), Codex stay-on-model prompt (85b10ddf4e08), lead follow-through H1 (33156df82608) | All six are a pasted message not being submitted or its start not being recognized; the others are different problems. Card 5e2b8725 | user |

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

### Scope

This thread owns the concerns of the six folded threads (Decision 3); their stub summaries and the plans they cite are inputs. Pi/OpenRouter, Codex first-hook recovery, the Codex stay-on-model prompt and lead follow-through bookkeeping are out of scope.

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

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
