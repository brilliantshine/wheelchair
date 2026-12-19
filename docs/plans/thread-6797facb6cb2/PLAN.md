---
slug: thread-6797facb6cb2
status: planning
created: 2026-12-18
---

# Keep the lead responsive while work runs

Read IDEA.md for the confirmed goal and MAP.md for the delivery and runtime evidence.

## Open Questions

No user decision is needed while the implementation approaches are being compared.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | A native shell job belongs to one turn and is stopped on abort | How to yield and resume the lead while retaining the exact work and its cancellation controls | Yes | Open |
| W2 | Both user messages had steer receipts before the lead replied | Which event proves a public reply and which evidence can safely tie an unresolved message to a turn | Yes | Open |
| W3 | Idle holds, dead leads, and quiet live leads need different recovery | What the existing retry, Stop and send, and restart routes can guarantee about preserved input and decisions | Yes | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning | The lead must be reachable in the normal wait case and recoverable when it cannot respond | user |
| D2 | A prompt lead reply is the primary requirement | A worker can fail and the lead can handle it as long as the person can reach the lead | user |
| D3 | Use the native full-suite wait as the acceptance fixture | Both status messages reached the same running lead turn, yet the lead continued timed shell polls for minutes | defaulted |

## Spec

### S1. Keep the lead available during managed waits

Cover the thread lead waiting for full-run tests, the pull-request check, or a helper result. A newly received status question must get an opportunity for a public lead reply before another repeated wait. The reply must report what is known and what the lead is waiting for. The active test process or external check continues, and its eventual result still reaches the original workflow once. The lead may apply a correction or stop during the wait through the existing controls. Preserve the existing workflow checks before push or completion.

### S2. Show what Wheelchair knows in thread chat

Use hub-owned evidence to distinguish a message still waiting for delivery, one the running lead accepted, one whose delivery is uncertain or blocked, and a confirmed public reply where the evidence supports the match. Keep that evidence separate from the lead's activity. Show a short description of known activity or a known delivery block, including a missing-contact state when current activity is unavailable. Do not treat a provider receipt, tool call, or unrelated helper's stall as a reply from the lead. Do not expose command text, private input, internal cards, or tool output.

### S3. Return control when a lead cannot reply

Use the existing delivery and restart safeguards to show an appropriate action when the lead is blocked, unresponsive, or gone. A retry or restart must preserve pending messages, uncertain accepted messages, and recorded decisions without redelivering an accepted input or repeating its effects. Reconcile a concurrent reply or completion before attesting that recovery is needed. Unknown outcomes must remain visible as unknown. Helper failures remain the lead's responsibility.

### Validation to refine with the implementation design

- `node --test machine/test/native-runner.test.js machine/test/native-providers.test.js`
- `npm --prefix viewer test -- test/app-chat-sent.test.js test/app-queue-watchdog.test.js test/app-live-restart.test.js test/app-restart-queue.test.js test/app-native-history.test.js`
- Cover the normal full-suite wait with two user messages and a public status reply before command completion. Exercise a silent command, unsupported or uncertain steering, lead failure, and a reply arriving as recovery begins. Include a focused browser test for the actual thread chat behavior.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

## Implementation Tasks

## Log

The map was checked against the pinned local code. Its remote freshness check could not run because DNS resolution failed. It also identifies outstanding questions about public reply attribution and the scope of current recovery.
