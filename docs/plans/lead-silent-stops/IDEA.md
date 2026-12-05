---
slug: lead-silent-stops
status: confirmed
mode: thorough
created: 2026-12-05
---

# Keep leads moving when work is still waiting

## What we're building

Wheelchair should notice when a lead ends its turn while a clear next step is still waiting. It should give the lead a chance to continue and tell you what got stuck if the reminder fails. It should also handle the case where the agent has stopped but Wheelchair never hears that the turn ended.

## Why — the problem

You sometimes have to prompt an agent again after it stops early. The app already checks whether workers and verifiers report back, but a lead can go idle after you tell it to proceed. If Wheelchair misses the end of a turn, it can keep showing the agent as working and leave messages queued.

## What good looks like

- After you tell a lead to proceed with a clear step, you can put the thread down. The lead continues, or the thread tells you where it stopped and what you can do.
- When there is reliable evidence that a turn ended, Wheelchair can recover the missed signal so queued messages can move again.
- A lead can finish an ordinary conversation or wait for you, another agent, or a running command without being told to keep going.

## Not doing

Changing which models run the workflow or trying to read intent out of every chat reply.

## Constraints

A reminder must stay within the work you already authorized. Recovery must avoid replaying an action or interrupting an agent that is still working.
