---
slug: internal-subagents
status: planning
created: 2026-12-05
---

# Internal subagents on Agents

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

### Agree the mockups

- **Context** — The Agents tree needs to show internal subagents beneath the session that started them.
- **Outcome** — Collin approved the layout with one copy change. Update the role label in both drafts to **Internal** before recording the agreed files.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Claude documents [subagent start and stop hooks](https://code.claude.com/docs/en/hooks#subagentstart) with a shared agent ID | Confirm usable start/stop evidence and how resumption, interruptions and hook delivery affect the display | Yes | Open |
| 2 | Codex 0.172.0 persists [some legacy activity events](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/rollout/src/policy.rs#L1036-L1061) and exposes [agent identity on spawn](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/src/tools/handlers/multi_agents/spawn.rs#L1102-L1166) plus [per-agent status in wait results](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/src/tools/handlers/multi_agents/wait.rs#L1389-L1416) | Check whether the [dedicated Codex start and stop hooks](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/lib.rs#L500-L534) are usable through Wheelchair's launch path. Compare with the saved-log evidence for older installations | Yes | Open |
| 3 | Installed Kimi Code 2.9.0 documents [one wire log per agent](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/sessions.md#session-storage) and [background task lifecycle records](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/customization/agents.md#storage-location-in-the-session-directory) | Check which fields in the installed wire format identify a child’s own start and terminal state. The current binding and turn parser read only the main agent. See `connectors/kimi/machine.js:128-149,232`. | No | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning | Collin selected Thorough. | user |
| 2 | Confirmed IDEA.md | Collin agreed to show terminal-less internal subagents in the Agents tree with status where available. | user |
| 3 | Label the role **Internal** | Collin wrote: “just label it "internal". but looks good otherwise” | user |

## Spec

### Behavior

Show internal subagents under the Wheelchair session where they were observed. Use **Internal** as the role label on their tiles and in the details panel. The screen needs to distinguish a subagent’s own lifecycle from the parent’s request to create it. Missing evidence must leave the child’s current status uncertain. A successful spawn tool result proves that a child was created. A parent turn ending does not establish what the child did. On the local Codex 0.172.0 install, `codex features list` reports the legacy multi-agent feature enabled and the v2 feature disabled. Per-thread and per-machine configurations may differ.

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
|---|-----------|--------------------|------|-----------|------------|

## Log
