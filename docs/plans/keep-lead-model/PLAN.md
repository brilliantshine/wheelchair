---
slug: keep-lead-model
status: ready-for-review
created: 2026-12-05
---

# Keep GPT leads on their assigned model

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Trace the cutoff and verify both switching and waiting. | user |
| 2 | Preserve the lead's assigned GPT model and reasoning setting through usage limits. | Collin confirmed the behavior in IDEA.md. | user |
| 3 | Overlap with 0c86c36989b9: Keep model protection at the usage limit in this plan. The other thread plans to start a successor before the limit and also needs to preserve the model at that handoff. (overlap card 5b0b0c6a-09f3-4f60-8380-8fe962c1e853) | A lead can still reach the limit when there is no successor account available. | user |
| 4 | Prevent the first Luna turn. Pursue a Codex opt-out before implementing the Wheelchair integration. | Collin chose prevention when offered after-the-fact recovery. | user |
| 5 | Detect and recover using the existing Codex release. Supersedes decision 4 and withdraws the proposed public comment. | Collin chose to ship the workaround now, accepting that Codex may already have run a Luna turn. | idea-change |
| 6 | Use Codex rollout evidence and the existing account switch and usage-limit hold. Apply the saved model and effort on every protected recovery. | This keeps the thread and its queue in place and uses the same reset rule as an ordinary account pause. | defaulted |

## Spec

1. **Detect the downgrade on the completed Codex turn.** Extend the Codex connector's existing incremental rollout scan at `agent-turn-complete` to identify the completed turn's model from its trusted `turn_context` record. Accept the Codex reserve slug `gpt-reserve` and Luna-family model names, including versioned slugs, when the hub's saved assignment is a known non-Luna model. Apply recovery to ordinary GPT thread leads. Use the matching Codex thread and turn identity when present, with the existing rollout offset and delivered event id guarding against old, duplicate, unrelated, or partial records. Keep the model in the hub's session record as the assigned model. Carry the effective model as optional evidence from the Codex connector to the machine event and the hub; old events and missing evidence use the existing behavior.
2. **Hold messages before recovery.** On a fresh downgrade, persist the recovery marker before accepting another queued turn. Preserve the existing usage-limit handling, account eligibility, preflight and reset calculation. Prefer the existing limit and the ordinary account's last known ordinary usage, and use the machine's existing fallback wait when a reliable reset is unavailable. Treat the evidence as a limit for switching this lead away from its affected account. Reserve usage itself cannot clear the hold. Preserve user messages and lead prompts in their existing order. A duplicate event, competing ordinary limit signal, compact request, or queue tick must leave at most one recovery active.
3. **Resume the original conversation with the assigned model and effort.** First use the existing same-provider GPT account switch if another account has room. Send the hub's saved effort with the saved model and make Codex's resume argv use both explicitly. The parameter is optional for older callers. A legacy session without saved effort retains the machine's saved effort if available. If no other account is eligible, keep the hold until the existing reset timer expires, then relaunch the same Codex conversation on its current account through the existing switch operation. Clear the hold only on the matching ready event and queue one continuation. Use copy that accurately distinguishes a fresh launch on the same account from an account change. Record a switch in account history only when the account actually changes. Persist the hold and switch id so transient transport failure or a hub restart cannot send a queued turn into the downgraded pane. A failed request or resume follows the existing retry or stopped-session reporting, with the hold preserved for any still-live downgraded session. Bound automatic retry attempts by the existing switch operation and retry interval.
4. **Verify observable recovery.** Extend `machine/test/switch-http.test.js` and the existing Codex connector or machine fixture tests to prove the rollout evidence, explicit model and effort on resume, older switch bodies, and the same-account launch. Extend `viewer/test/app-switch.test.js` to prove that a second account receives the pin, a sole account waits before relaunch, only matching readiness releases queued messages, and failed or duplicate signals stay held. Exercise alternate-account switch and normal, non-Luna leads with the existing fixtures. Check resume precedence against a saved Luna rollout with an isolated Codex home and local fixture or equivalent upstream-test evidence. Update the usage-limit answer and index in `docs/guide/`.
   - `node --test viewer/test/app-switch.test.js`
   - `node --test machine/test/switch.test.js machine/test/switch-http.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Codex can run a Luna turn before Wheelchair receives the turn-complete evidence. | Collin chose recovery on supported Codex releases so the fix can ship now. | user |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since the last round:** First review covers the complete recovery Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

### Codex behavior checked during planning

Codex CLI 0.174.0 can [replace the model and effort in the same process](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/app/backend_banner_fallback.rs#L46-L112). Codex 0.172.0 [keeps explicit model and reasoning overrides when merging persisted resume metadata](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server/src/request_processors/thread_processor.rs#L306-L337). A regression check will cover Wheelchair's launch arguments and a resumed conversation with a saved Luna model.

The [upstream opt-out request](https://github.com/openai/codex/issues/41277) remains relevant if Codex adds this control.
