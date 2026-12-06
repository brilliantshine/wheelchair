---
slug: lead-account-succession
status: planning
created: 2026-12-05
---

# Switch lead accounts before usage runs out

**Idea:** `IDEA.md`

## Open Questions

### Overlap with 8bab39972da9: Which account and model can take over?
- **Context:** Stop leads from auto-switching to gpt-luna is investigating a reported downgrade in the existing in-place switch. The other lead reports that the downgrade source remains unknown and there is no new shared eligibility rule yet. The succession path also needs to choose an account without silently downgrading the lead.
- **Recommendation:** Preserve the outgoing lead's model and reasoning effort for a same-provider account handoff. Keep diagnosis of the existing in-place switch with the other thread.

### Q2. When should Wheelchair switch accounts?
- **Context:** Current live switching reacts to a usage limit. A proactive handoff can use the existing usage reserve or offer the switch for Collin to approve.
- **Recommendation:** Use the existing reserve and switch automatically between turns when another eligible account is available.

### Q3. Which accounts can take over?
- **Context:** Thread leads currently stay on their original provider.
- **Recommendation:** Start with another account on the same provider, preserving the thread's provider and model choices.

### Agree the mockups
- **Context:** Review the finished and current lead nodes on the Agents tab at desktop and phone sizes.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Startup can fail | How to keep the current lead available until its successor can take over | No | |
| 2 | A child can finish during the handoff | How to deliver queued messages and reports once across the switch | No | |
| 3 | Restart context has a limited message window | How to supply the history and current step promised in the idea | No | |
| 4 | Agents shows only the newest lead | How to keep successive leads legible on phone and desktop | No | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly. | Cover the handoff and its recovery cases together. | user |
| 2 | Overlap with bb4dfa1a4674: Leave automatic resumption of unfinished actions to Automatic lead follow-through, which is planning saved requests, decisions, and PR work across lead recovery. (overlap card c3e95885-6572-4289-80e1-3eec543ea42c) | Keep the lead account handoff focused on supplying thread context and delivering messages. | user |

## Spec

### Thread context and recovery

Give the successor the same thread and worktree, conversation history, current step, open cards, and queued messages it needs to take over. Preserve delivery of live child reports and messages through the handoff. Automatic lead follow-through owns saving and automatically resuming unfinished actions such as opening a PR. Reuse its continuation path once available.

### Mockups

Pending agreement.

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
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
