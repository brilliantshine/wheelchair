---
slug: lead-account-succession
status: planning
created: 2026-12-05
---

# Switch lead accounts before usage runs out

**Idea:** `IDEA.md`

## Open Questions

### Agree the mockups
- **Context:** Collin agreed to the desktop and phone layouts and asked for previous leads to read “Superseded.” Check the revised files before closing this item.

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
| 3 | Overlap with 8bab39972da9: Try to preserve the outgoing lead's model and reasoning effort on another eligible account. If necessary, select a successor using the lead model settings and provider ladder. The other thread investigates the reported downgrade in the existing in-place switch. (overlap card a82c893b-285e-46fa-8e81-1dbf4ad098d3) | Preserve the current setup where possible and use Collin's lead preferences when it cannot carry over. | user |
| 4 | Switch automatically when usage reaches the existing reserve and an eligible alternative account is available. Make the handoff between turns. | Keep work moving while Collin is away. | user |
| 5 | Use “Superseded” for the status of a lead that handed off to a successor. | Distinguish an account handoff from other agents finishing their work. | user |

## Spec

### When to switch

Use the existing usage reserve to detect that a lead's account is getting low. Switch automatically at a turn boundary when an eligible alternative is available. Keep the current lead in place until a replacement is ready to take over.


### Thread context and recovery

Give the successor the same thread and worktree, conversation history, current step, open cards, and queued messages it needs to take over. Preserve delivery of live child reports and messages through the handoff. Automatic lead follow-through owns saving and automatically resuming unfinished actions such as opening a PR. Reuse its continuation path once available.

### Successor account and model

Prefer a different eligible account that can run the outgoing lead's provider, model, and reasoning effort. If no such account is available, use the lead's current model settings and provider ladder to choose an eligible successor account, including on a different provider. Always exclude the outgoing account from successor placement. A handoff can proceed only when there is an eligible alternative.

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
