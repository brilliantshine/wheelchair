---
slug: agy-stuck-working
status: planning
created: 2026-11-28
---

# Stop Antigravity sessions from getting stuck working

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: How should submit verification and retries work when Antigravity drops a message?
- **Context:** On this machine, 6 of 369 Antigravity submits vanished silently: `tmux paste-buffer -p` + `send-keys Enter` succeeded, the hub shifted the queue and marked `turn_ended = false`, but Antigravity never called `HandleUserInput` and sat at an empty `>` prompt.
- **Options:**
  1. **Verify and retry inside `/submit` (recommended):** After pasting and pressing Enter, check for ~2–3s whether Antigravity accepted the message (new `USER_INPUT` in transcript or pane left the idle prompt). Re-send Enter if text is stuck in the input box, or re-paste if the box is empty and transcript did not advance (up to 2 retries). Return an error if still unaccepted so the hub keeps the message in the queue for its 5s retry timer.
  2. **Fail fast and rely on hub's 5s queue timer:** One attempt + brief check (~1.5s), then return an error immediately so the hub retries every 5 seconds.
  3. **Fire-and-forget submit + idle-only recovery:** Keep `/submit` unverified and only unstick the session after an idle timeout (drops the lost message unless the hub re-queues it).
- **Recommendation:** Option 1 — transparent ~2–3s self-healing with zero lost messages and clean fallback to the hub's queue retry.

### Q2: How should wheelchair recover if an Antigravity session sits idle at `>` while still marked working (missed `Stop` hook)?
- **Context:** Even after fixing dropped submits, if a `Stop` hook ever fails to fire or gets lost after a real turn, the hub keeps `turn_ended = false` and holds all queued messages indefinitely.
- **Options:**
  1. **Auto-recover after a ~20s idle grace window (recommended):** When the machine's poll sees the pane continuously at the idle prompt (`? for shortcuts`, no `esc to cancel`, empty `>` box) for ~20s AND the bound transcript shows the last turn already produced a `PLANNER_RESPONSE` (or no turn is running), emit a synthetic `turn-ended` event.
  2. **Longer 60s grace window:** Same auto-recovery, waiting 60s before synthesizing `turn-ended`.
  3. **Alert only (no automatic turn-end):** Surface a manual "Unstick" / needs notice instead of automatically closing the turn.
- **Recommendation:** Option 1 — fast automatic recovery without risking false positives during thinking or tool calls.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | Collin picked Thorough on the mode question. | user |
| 2 | Skip UI mockups. | This feature has no visible UI changes; it is machine-service and connector plumbing. | defaulted |
| 3 | Delete temporary tmux paste buffers on submit (`paste-buffer -d` plus cleanup on failure) and short-circuit `Enter` if `paste-buffer` fails. | Prevents leaking `wc-*` tmux buffers (already done for login codes at `machine/service.js:2296`) and avoids sending a stray Enter after a failed paste. | defaulted |
| 4 | Add a short settle pause (50 ms, configurable/zeroable in tests) between `paste-buffer -p` and `send-keys Enter`. | Reduces bracketed-paste vs Enter races in TUI CLIs without noticeable latency. | defaulted |
| 5 | Keep all Antigravity-specific detection in `connectors/agy/machine.js` behind optional connector members declared in `connectors/contract.js` and documented in `connectors/README.md`. | Required by `connectors/README.md` and enforced by `machine/test/name-guard.test.js` and `machine/test/connectors-contract.test.js`. | defaulted |
| 6 | Preserve `pending_initial` on `submit()` failure during readiness (`machine/service.js:1265`) instead of clearing it before submit succeeds. | Prevents losing the initial `[wc:role]` prompt if its submit fails and needs retry on the next readiness tick. | defaulted |
| 7 | Before `source_transcript` is bound (first `[wc:role]` submit), verify submit acceptance via the tmux pane leaving the idle prompt; once bound, check both transcript `USER_INPUT` growth past the pre-submit offset and pane state. | `agy` only binds `source_transcript` on the first `Stop` hook, so the first turn cannot use transcript offset yet. | defaulted |

## Spec

*(In progress — will be completed once Q1 and Q2 are settled.)*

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

- 2026-11-28: Mapper finished (`7f1f09ef`), wrote `docs/maps/session-submit-turns.md`, `docs/maps/agy-turn-contract.md`, and `docs/plans/agy-stuck-working/MAP.md`. Checked `session leads`: only `1934178a609d` ("Theme support for the graph viewer") is active, no overlap.
