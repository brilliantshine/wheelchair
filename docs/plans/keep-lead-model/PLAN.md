---
slug: keep-lead-model
status: planning
created: 2026-12-05
---

# Keep GPT leads on their assigned model

**Idea:** `IDEA.md`

## Open Questions

### Q1. Does the fix have to prevent the first Luna turn?

Codex 0.172.0 has no supported opt-out for its automatic TUI fallback. A Wheelchair guard can detect the changed rollout model and switch or pause the session, but the first Luna turn may have already run. Full prevention needs a Codex change that lets Wheelchair disable fallback. Recommend preserving the original requirement.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Codex 0.172.0 can [change the model and effort automatically inside the TUI](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112). | Check whether the installed release offers a per-session opt-out. | Yes | Found no supported opt-out in the installed release's feature list or the versioned schema. Promoted to Q1. |
| W2 | The hub sends the model, and the machine uses its own saved effort. A session recovered from tmux can lack effort. | Verify the pinned model and effort on resume with a scratch rollout recording a different model. | Yes | Pass the hub's saved effort explicitly if recovery is in scope. Resume precedence still needs a wire test. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Trace the cutoff and verify both switching and waiting. | user |
| 2 | Preserve the lead's assigned GPT model and reasoning setting through usage limits. | Collin confirmed the behavior in IDEA.md. | user |
| 3 | Overlap with 0c86c36989b9: Keep model protection at the usage limit in this plan. The other thread plans to start a successor before the limit and also needs to preserve the model at that handoff. (overlap card 5b0b0c6a-09f3-4f60-8380-8fe962c1e853) | A lead can still reach the limit when there is no successor account available. | user |

## Spec

- On a GPT lead's usage limit, preserve the lead's assigned model and reasoning setting through the existing same-provider account switch. If there is no eligible account, wait for reset and continue the same conversation with that assignment.
- Cover the Codex path that can switch models within the same session when the limit hits. Keep the existing switchover as the handoff at the limit, with early successor placement owned by the other thread.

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
