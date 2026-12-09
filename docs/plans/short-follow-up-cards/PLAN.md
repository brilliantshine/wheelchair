---
slug: short-follow-up-cards
status: planning
created: 2026-12-09
---

# Shorter follow-up cards

**Idea:** `IDEA.md`

## Open Questions

### Q1: Agree the mockups

Review the split offer and its later confirmation on phone and desktop. Check both the short choice and the expanded follow-up scope.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Both screenshots repeat the same follow-up brief | Confirm how a later consent card can reference the saved scope and still carry its own approval | Yes | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode | Plan for both displays, existing cards and exact approval. | user |
| 2 | Cover split offers and follow-up confirmations, including older cards with a saved brief | The phone and desktop screenshots show the same long brief across two different question paths. | user |

## Spec

### Decision copy and full scope

- Keep the visible explanation to one or two short sentences per choice. Make the exact scope available before choosing, including the follow-up title, full summary, dependency, commits and group when applicable. Use the same frozen scope for a confirmation that repeats an earlier offer. Expanding the scope never submits an answer.
- Apply the same presentation on the thread page and in its assistant popup. Preserve other question behavior, including mockup approvals and the option to answer in your own words.
- Update the agent rules and the user guide. Explain how to write the short decision text and how to make the full scope available on both paths.

### Exact scope and saved cards

- Bind new split and follow-up confirmations to the same scope the card displays. A later confirmation still needs its own accepted answer where today's flow requires it. Preserve the rules for typed answers, existing approvals and one child per accepted decision.
- Read full details from verifiable saved scope or the exact fields on an older card. When old data cannot establish exact scope, keep the original text and existing recovery behavior. Displaying old text grants no new authority.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
