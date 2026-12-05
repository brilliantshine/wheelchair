---
slug: lead-silent-stops
status: confirmed
mode: thorough
created: 2026-12-05
---

# Keep leads moving when work is still waiting

## What we're building

Wheelchair should notice when a lead ends its turn while a clear next step is still waiting. It should help the lead continue automatically, including when the work starts in chat. It should also handle the case where the agent has stopped but Wheelchair never hears that the turn ended.

## Why — the problem

You sometimes have to prompt an agent again after it stops early. The app already checks whether workers and verifiers report back, but a lead can go idle after you tell it to proceed. If Wheelchair misses the end of a turn, it can keep showing the agent as working and leave messages queued.

## What good looks like

- After you tell a lead to proceed with a clear step, you can put the thread down. The lead keeps going without asking you to restart it after a pause. It asks you when a real blocker needs your decision.
- When there is reliable evidence that a turn ended, Wheelchair can recover the missed signal so queued messages can move again.
- A lead can finish an ordinary conversation or wait for you, another agent, or a running command without being told to keep going.
- If you only describe a problem and the lead finds a fix, it tells you what it found and asks in a card whether to continue.

## Not doing

Model selection, a chat toggle for follow-through, and a card that asks you to resume the lead just because it ended a turn.

## Constraints

A reminder must stay within the work you already authorized. Recovery must avoid replaying an action or interrupting an agent that is still working.
