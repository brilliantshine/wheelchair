---
slug: root-cause-fixes
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Fixes that find the cause, and builds that are solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: What happens when the real cause is too big to fix in this change?
- **Context:** Some causes are a design flaw in another area, far bigger than the fix asked for. Today the agent would patch locally without saying so.
- **Options:** (a) The fixer stops and asks Collin: fix the cause properly (maybe as a plan), or ship a clearly labelled stopgap plus an offered follow-up. (b) Always ship the stopgap and open a follow-up automatically. (c) Always fix the cause, however big.
- **Recommendation:** (a). Collin decides when it costs more; the stopgap is never silent.

### Q2: Do the cause and shortcut checks apply in lighter modes and Quick verification?
- **Context:** Two-part and proof-of-concept plans defer hardening; Quick verification checks only main behavior and obvious wiring (protocol/app/verifier.md:127).
- **Options:** (a) Always must-fix in every mode and level (except Skip, which has no checker). (b) Thorough and Full only. (c) Must-fix in every mode; Quick checks only the cause note, not a full shortcut audit.
- **Recommendation:** (c).

### Q3: Where does Collin read the cause note?
- **Context:** A small fix has no plan documents. The note must be readable later and by the checker.
- **Options:** (a) In the commit message and the Done card's note. (b) In the pull request description. (c) Only in the checker's brief.
- **Recommendation:** (a).

### Q4: How much does a plan have to say about where things live?
- **Context:** Today the Spec names owners only for consequential choices (protocol/app/lead.md:435).
- **Options:** (a) Every Spec has an "Owners" list: each new rule or piece of state and the part of the code that owns it, one line each; a design comparison only when the owner is genuinely unclear. (b) Keep today's rule and only add the shortcut check.
- **Recommendation:** (a).

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode thorough. | Collin picked it on the mode card. | user |
| D2 | Scope covers both root-cause fixes and solid new builds. | Collin chose "Include builds too" while the idea was still a draft. | user |
| D3 | The cause note scales with the fix: one line for an obvious fix (a typo, a wrong constant), a few lines naming what broke, where (file:line) and why the fix goes there for anything else. | IDEA.md: small fixes must not get noticeably slower. | defaulted |
| D4 | It applies to every fix path: lead small fix, after-done fix, PR repair, fixing someone else's PR, and build remediation after a failed check. | Band-aids come from all of them; MAP.md lists them. | defaulted |
| D5 | A worker that finds the cause outside its files reports it to the sub-lead (the existing ask, protocol/app/worker.md:44) and never patches around it inside its own files. | Patching inside the boundary is one source of band-aids. | defaulted |
| D6 | Reviewers and checkers get a named list of shortcuts: a rule duplicated in a second place, logic put in a caller instead of its owner, a special case for one input, and a retry, sleep, broad catch or fallback that hides a failure instead of fixing it. | Gives them something concrete to look for; Collin can see the list in the Spec. | defaulted |
| D7 | realism.md gains a sentence: the realism bar decides which cases we handle, never how well a handled case is built. | The scope rules can be misread as "build it the quick way". | defaulted |

## Spec

To be written once the open questions are settled.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
