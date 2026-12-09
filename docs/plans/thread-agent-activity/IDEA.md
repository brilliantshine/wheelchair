---
slug: thread-agent-activity
status: confirmed   # draft | confirmed
mode: two-part   # thorough | two-part | proof-of-concept
created: 2026-12-09
---

# See helper agents working from the thread

## What we're building

A live view, inside the thread itself, of the helper agents the thread has running
(mapper, designer, reviewers, verifiers, researchers, the sub-lead and its workers): which
ones are busy right now and roughly what each is doing. The thread stops going silent
while the lead waits on them.

## Why — the problem

When the lead hands work to helper agents and waits, the thread goes silent. The only
in-thread sign of activity is the pinned progress line, and that exists only during a
build or a plan review. Mapping, mockups, research, small-fix checks and the final
"check it yourself" run show nothing. Collin can't tell whether anything is happening, so
they open terminals or the Agents screen to check.

## What good looks like

- While any helper agent of the thread is working, the thread page shows it without
  Collin leaving the thread: each busy agent's plain title (as shown on the Agents
  screen) and what it is doing now.
- When an agent finishes or stops, that shows too, so a quiet thread means nothing is
  running, not "maybe something is stuck".
- An agent that looks stuck or has gone quiet stands out, rather than looking busy.
- It reads well on a phone and updates on its own, about as fast as the thread already
  updates.
- From it, one tap reaches that agent on the Agents screen for more detail.

## Not doing

- Not replacing the Agents screen; this is a summary in the thread, not the full tree.
- Not streaming agent terminal output or full transcripts into the thread.
- Not adding a chat message for every step agents take; no spam in the conversation.
- Not changing how agents do their work, report results, or how quiet-agent reminders work.

## Constraints

- Uses what the app already knows about sessions (the Agents screen's data), not new
  reporting duties for agents.
- Must work for every provider wheelchair runs agents on.
