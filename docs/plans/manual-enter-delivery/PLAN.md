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

### Q1: Which related threads fold into this one?
- **Context:** MAP.md "Gaps vs related threads" finds every related concern still open in code. Unopened stubs: Recover terminal message delivery (75dcf02f0dab), Recover a held lead draft safely (50b0f92be9d2), Recover browser terminal draft submission (1acc3b1193ae), Recover uncertain chat after terminal typing (844981eb7e2b), Fix Antigravity's early handoff (e7943105068a), Fix stalled follow-up messages to idle designer (27ee29b777e4), Enroll Pi lead input in durable delivery (7dd35715a979), Recover when Codex misses its first hook (f5146889cb1a), Auto press the Codex stay-on-model prompt (85b10ddf4e08), Make automatic lead follow-through solid H1 (33156df82608).
- **Options:** (a) fold the six about a pasted message not being submitted or not starting; (b) also fold Pi enrollment and the Codex prompt; (c) fold only the five named in the brief.
- **Recommendation:** (a). The rest are about knowing when a turn ended, lead approval bookkeeping, or a model prompt; they stay separate.

### Q2: When the app cannot read the input box exactly, may it press Enter on its own paste?
- **Context:** MAP.md §3: Enter is withheld on draft_mismatch whenever the box text cannot be matched (multiline plus wrapping, truncated box, paste slower than 50 ms). That is the main cause of the stalls.
- **Options:** keep exact matching and improve the readers per provider; or press Enter when the app proves the box was empty, nothing else typed since, and its paste landed, then confirm the turn started from the transcript.
- **Recommendation:** to be drafted (design comparison).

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

## Spec

A plan with visible work lists its agreed mockups under “Mockups” (path, screen/state, size) instead of describing the look in prose.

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
