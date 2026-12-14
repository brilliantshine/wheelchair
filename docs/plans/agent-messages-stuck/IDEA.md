---
slug: agent-messages-stuck
status: confirmed
mode: thorough
created: 2026-12-13
---

# Get agent messages past Enter

## What we're building

Find why Wheelchair leaves messages sitting in agent terminals, then make those messages reach the agent automatically when the terminal is ready. Cover the agent types affected by the failure and check the other delivery paths where the same symptom can show up.

## Why

Collin is seeing more “An agent may have missed a message” warnings after recent updates, across several agent types. The message is visible in the terminal, but the agent only starts when Collin opens the terminal and presses Enter. That can stall a thread until someone notices.

## What good looks like

- Messages that used to sit in ready terminals reach the agent without a manual Enter, including when the terminal wraps the message.
- A message the agent already started on reaches it once, even when confirmation arrives late or Collin pressed Enter himself.
- If a prompt or someone else's draft prevents a safe send, Wheelchair keeps the message and shows what needs attention. When delivery is confirmed, the warning clears.
- The regression checks reproduce the failures we fix and verify delivery on the affected agent types.

## Not doing

- Automatically answering permission prompts or changing terminal shortcuts.
- Reworking delivery paths that the investigation finds unaffected.

## Constraints

- Preserve any text the user is typing and the order of waiting messages.
- Use diagnostic metadata and synthetic messages to reproduce the failures. Keep private message contents out of reports and test fixtures.
