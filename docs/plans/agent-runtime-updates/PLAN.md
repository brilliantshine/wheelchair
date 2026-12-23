---
slug: agent-runtime-updates
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Keep agent programs and their models current

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

### Q2: How should GPT tiers follow the newest model?
- **Context:** Codex has no family names. Wheelchair already reads Codex's own model list (`~/.codex/models_cache.json`, written by Codex) and finds newer models per family (`codex/model.sh:524`), but only shows a heads-up.
- **Options:** (a) a "Latest <family>" choice that resolves to the newest listed model in the same family and major version at each agent start; (b) same but across major versions too; (c) keep the heads-up only.
- **Recommendation:** (a).

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is two-part. | Chosen on the mode card. | user |
| 2 | Automatic program updates are on by default, with an off switch in Settings. | Collin asked for automatic updates; the off switch is in IDEA's What good looks like. | defaulted |
| 3 | Wheelchair runs the updates itself on each machine (using each connector's existing install recipe), instead of turning on Claude Code's own updater. | One mechanism for every program, and it can wait until no agent of that program is mid-turn on that machine. | defaulted |
| 4 | Program updates cover every installable program (Claude Code, Codex, Antigravity, Kimi Code, Pi). "Follow the newest model" covers Claude and GPT in this thread. | Those are the families Collin named; others already have discovery and can follow later. | defaulted |
| 6 | Claude tiers default to the family names (`haiku`, `sonnet`, `opus`, `fable`, shown as "Latest <family>"). Existing Claude pins that equal the old built-in default for that tier move to the family name, keeping their effort; pins Collin chose himself stay. | Card 613c40ec: "Yes, switch them". | user |
| 5 | No designer: the visible change is a version, last-update time and resolved model line in existing Settings rows. | Trivial visible part. | defaulted |

## Spec

(written once the open questions are settled)

Settled so far:
- Claude default pins become family names; one-time migration of pins equal to the old exact defaults (Decision 6).

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
