---
slug: agent-runtime-updates
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Keep agent programs and their models current

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

### Q1: Should Claude tiers follow the newest model by default, including Collin's current pins?
- **Context:** Claude Code already accepts family names (`opus`, `sonnet`, `haiku`, `fable`) and Settings already lists them as "Latest Opus" etc. (`connectors/claude/manifest.js:39`). Defaults are exact names (`connectors/registry.json` claude `models.pins`), and Collin's pins in `~/.wheelchair/models` are exact (`claude.heavy = claude-opus-5-5`). With the program kept current, a family name picks up a minor release at the next agent start.
- **Options:** (a) make "Latest <family>" the default and switch existing exact Claude pins that match the old default to it; (b) default only for fresh installs, leave existing pins; (c) keep exact defaults, add a "newer Claude model" note like GPT's.
- **Recommendation:** (a).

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
| 5 | No designer: the visible change is a version, last-update time and resolved model line in existing Settings rows. | Trivial visible part. | defaulted |

## Spec

(written once the open questions are settled)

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
