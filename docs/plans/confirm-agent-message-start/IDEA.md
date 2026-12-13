---
slug: confirm-agent-message-start
status: confirmed
mode: thorough
created: 2026-12-13
---

# Confirm agents start on delivered messages

## What we're building

When Wheelchair sends an ordinary message to a non-lead agent, check that agent's own log for a sign it started on the message. If it did not start, try once more when the input box is clear. If the retry is unsafe or still fails, tell the user and the sending agent.

## Why

A terminal prompt can swallow a message even after Wheelchair types it in. The idle backstop lets the next message go out after a missed turn-end signal, but it cannot tell whether the agent picked up the message it was sent.

## What good looks like

- A message the agent starts on is left alone, including when the log confirms it late.
- A dropped message gets one automatic retry when the input box is safe. Other text, prompts and unreadable screens are left alone.
- If Wheelchair cannot confirm delivery after a safe retry, or cannot safely retry at all, the user sees one clear alert and the sender knows Wheelchair kept the message. Ordinary messages wait while the issue is open.
- Once the user clears the issue and dismisses the alert, Wheelchair checks again before trying the same message. A late start settles the alert without another send.

## Not doing

- Changes to lead message delivery, Send now or managed turns.
- Answering terminal prompts automatically or investigating why other turn signals arrive late.

## Constraints

- Build on the idle backstop merged in PR #366.
- Run the engineering pilot for this feature and save its result with the plan.
