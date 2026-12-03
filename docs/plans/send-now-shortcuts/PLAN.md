---
slug: send-now-shortcuts
status: planning
created: 2026-12-02
---

# Make "Send now" send immediately in Claude, Codex, and Antigravity

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: Confirm the exact mid-turn steer shortcut per CLI
- **Context:** Checked against the CLIs installed on this machine (`claude` 2.1.335, `codex` 0.172.0, `agy` 1.5.22):
  - **Antigravity (`agy`):** `Enter` queues until the turn ends by default; `Alt+M` (`M-m` in tmux) is "Submit (alternate)" and steers at the next step (unless the user set `queuedMessages: "send-immediately"`, in which case `Enter` already steers).
  - **Codex (`codex`):** `Enter` already steers mid-turn (`Tab` is the queue shortcut).
  - **Claude Code (`claude`):** `Enter` mid-turn queues the message to be picked up at the next tool boundary (steers without cancelling the running tool).
- **Options:**
  - `confirm`: Use `Alt+M` (`M-m`) for `agy` (respecting `queuedMessages` if set to `send-immediately`, and falling back to `Enter` when idle), and `Enter` for Codex and Claude.
  - `custom`: Use a different shortcut for one or more of Claude, Codex, or `agy` (Collin specifies in chat).
- **Recommendation:** `confirm` — matches the actual defaults of all three installed CLIs and avoids toggling `agy` into queueing when `send-immediately` is configured.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | `MAP.md` | `connectors/agy/machine.js:210` accepts `submitCheck` immediately whenever `baseline.wasBusy` is true, even if the message is still sitting in the input box. | No | Check during Spec writing once Q1/Q2 settle how `agy` submits mid-turn. |
| 2 | `MAP.md` | `viewer/app/sessions.js:653` resets `turn_started_at` and starts a new turn record on `sendNow` (`midTurn: true`). | No | Verify whether existing tests expect this before touching it. |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | User chose Thorough on the mode question. | user |
| 2 | Kimi and Pi keep existing paste + `Enter` behavior. | `IDEA.md` scopes new mid-turn shortcuts to Claude, Codex, and `agy`; other connectors fall back cleanly. | defaulted |
| 3 | When a session is already idle by the time a `Send now` submit reaches the machine, send normal `Enter` instead of a mid-turn shortcut. | Prevents an alternate key like `Alt+M` or `Esc` from misfiring on an idle prompt if the turn finished right before delivery. | defaulted |
| 4 | "Send now" steers at the next step rather than interrupting the active tool/step. | User picked "Steer at the next step" on Q1. | user |

## Spec

*In progress — will be filled as Open Questions settle.*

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

- 2026-12-02: `IDEA.md` confirmed; `PLAN.md` created (`status: planning`); `session leads` checked with no active overlapping threads.
