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

### Q1: Should "Send now" steer at the next step, or interrupt the current step?
- **Context:** Right now, tapping **Send now** pastes the message and presses `Enter` with no mid-turn flag. In a busy terminal, each CLI handles mid-turn input differently:
  - **Claude Code:** `Enter` queues the message to be picked up at the next tool boundary; `Esc` interrupts the current step so queued input runs right away.
  - **Codex CLI:** `Enter` steers the running turn (while `Tab` queues for the next turn); `Esc` interrupts.
  - **Antigravity (`agy`):** `Enter` queues until the turn ends by default; `Alt+M` toggles to mid-turn steering (next model step); `Esc` interrupts.
- **Options:**
  - `steer`: Use each CLI's mid-turn steer shortcut (lets the active tool finish safely, then injects your message on the next step).
  - `interrupt`: Send `Esc` to stop the current step when busy, then paste and press `Enter` so it responds immediately.
  - `specify`: Tell us the exact shortcut you want sent for Claude, Codex, and `agy`.
- **Recommendation:** `steer` — it delivers your message into the running turn without killing in-flight tool calls or leaving half-finished commands behind.

### Q2: Confirm exact terminal shortcuts and config assumptions for Claude, Codex, and `agy`
- **Context:** Depending on Q1, some shortcuts are config- or terminal-dependent (for example, `agy`'s `Alt+M` toggles relative to `queuedMessages`, and Claude's mid-turn `Enter` vs `Ctrl+Enter` / `Esc` depends on how Claude Code handles it in tmux).
- **Options:** Confirm the exact key sequence per CLI once Q1 is settled.
- **Recommendation:** Decide after Q1.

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
