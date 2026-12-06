---
slug: keep-lead-model
status: planning
created: 2026-12-05
---

# Keep GPT leads on their assigned model

**Idea:** `IDEA.md`

## Open Questions

### Q2. Publish the CLI requirements on the existing Codex request?

The [open request for a Luna Reserve opt-out](https://github.com/openai/codex/issues/41277) covers the same choice for Codex Desktop. The CLI requirements and proposed public comment are in the Log.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Codex 0.172.0 can [change the model and effort automatically inside the TUI](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112). | Check whether the installed release offers a per-session opt-out. | Yes | Found no supported opt-out in the installed release's feature list or the versioned schema. The latest stable release checked, 0.174.0, still has the same automatic switch and no supported opt-out found in its config schema or feature registry. |
| W2 | The hub sends the model, and the machine uses its own saved effort. A session recovered from tmux can lack effort. | Verify the pinned model and effort on resume with a scratch rollout recording a different model. | Yes | Pass the hub's saved effort explicitly if recovery is in scope. Resume precedence still needs a wire test. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Trace the cutoff and verify both switching and waiting. | user |
| 2 | Preserve the lead's assigned GPT model and reasoning setting through usage limits. | Collin confirmed the behavior in IDEA.md. | user |
| 3 | Overlap with 0c86c36989b9: Keep model protection at the usage limit in this plan. The other thread plans to start a successor before the limit and also needs to preserve the model at that handoff. (overlap card 5b0b0c6a-09f3-4f60-8380-8fe962c1e853) | A lead can still reach the limit when there is no successor account available. | user |
| 4 | Prevent the first Luna turn. Pursue a Codex opt-out before implementing the Wheelchair integration. | Collin chose prevention when offered after-the-fact recovery. | user |

## Spec

- On a GPT lead's usage limit, preserve the lead's assigned model and reasoning setting through the existing same-provider account switch. If there is no eligible account, wait for reset and continue the same conversation with that assignment.
- Require a released Codex per-invocation opt-out before integrating strict prevention. It must take effect on initial launch and resume, preserve the pinned model and effort, and surface the usage limit in a form that Wheelchair can use to switch accounts or wait.
- Confirm the opt-out with a simulated exhausted account that offers Luna Reserve. The test must capture outbound inference requests and show zero requests for any fallback model before, during, and after limit handling.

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

### Upstream dependency

Codex CLI 0.174.0 still [opts into Luna Reserve in the TUI](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/app/background_requests.rs#L861-L873) and [can replace the model and effort in the same process](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112). The integration awaits a supported opt-out. The state stays `planning`.

### Draft comment for openai/codex issue 41277

Could this setting also be exposed per invocation in the Codex CLI, including on `codex resume`? A supervisor can launch an interactive session with an explicit model and reasoning effort, then resume on another signed-in account or wait for reset when it receives a usage-limit signal.

Codex CLI 0.174.0 advertises Luna Reserve support from the TUI and can replace both settings on the active thread. With an opt-out, please keep the selected model and effort, stop before sending any fallback request, and surface the usage-limit failure and reset time when available. That lets the supervisor preserve the same conversation while handling the limit. [Codex 0.174.0 fallback code](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112)
