---
slug: agy-stuck-working
status: confirmed
mode: thorough
created: 2026-11-28
---

# Stop Antigravity sessions from getting stuck working

## What we're building

Reliable message delivery and turn-end recovery for Antigravity sessions in wheelchair. When wheelchair sends a message to an Antigravity session, it makes sure the message actually arrived instead of silently vanishing, and if an Antigravity session ever sits idle at its prompt while wheelchair still thinks it is busy, wheelchair recovers automatically so queued messages keep moving.

## Why — the problem

Antigravity sessions occasionally drop a pasted message right as wheelchair sends it (seen on 6 of 369 sends on this machine, including the Theme support lead, its build runner, and the wheelchair project lead). Because Antigravity never receives the message, it stays idle at its empty prompt and never finishes a turn — leaving wheelchair stuck showing the agent as "working" and holding all later messages and agent replies in the queue until someone manually intervenes with **Send now**. If a turn-end hook ever fails to arrive after a real turn, the same deadlock happens.

## What good looks like

- Sending a message to an Antigravity session either gets accepted by Antigravity or is retried until accepted, never silently vanishing while leaving the session marked as working.
- A message that was already accepted is never accidentally sent twice.
- If an Antigravity session ever sits idle at its prompt while wheelchair still thinks a turn is running, wheelchair notices and unsticks the session so queued messages deliver on their own without manual **Send now** presses.
- Normal working turns (including long tool calls, thinking pauses, and quick turns) are never falsely interrupted or marked finished early.

## Not doing

- Modifying Antigravity's own binary or fixing bugs inside Antigravity itself.
- Rewriting how Claude, Codex, Kimi, or Pi sessions work (except for any shared cleanup like deleting temporary tmux paste buffers).
- Changing how **Send now** works in the browser UI.

## Constraints

- Must follow wheelchair's connector boundary: Antigravity-specific logic stays inside `connectors/agy/` and is exposed through the connector contract (`connectors/contract.js`, `connectors/README.md`), passing `machine/test/name-guard.test.js` and `machine/test/connectors-contract.test.js`.
- Must never duplicate a user message or agent result that Antigravity already accepted.
- Must work reliably in automated tests with fake tmux and without live Antigravity API calls.
