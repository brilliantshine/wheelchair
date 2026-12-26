---
slug: native-by-default
status: confirmed
mode: thorough
created: 2026-12-25
---

# Stuck agents get going again without Collin

(The folder keeps its first name, from when this plan was about removing terminals.)

## What we're building

When an agent stops moving, Wheelchair gets the work going again by itself: it retries,
presses Enter on a message left unsent, replaces the agent, or has the thread's lead do it.
Collin does not hear about stuck agents or unsent messages. The one thing he may ever be
asked to do is restart the lead, as a last resort.

## Why — the problem

A card says an agent missed its message. Collin opens the terminal, the agent is just
sitting there, sometimes with the message typed in and waiting for Enter. In the thread that prompted this, work
stood still for about 45 minutes until he asked what was going on; the lead then replaced
the agent in seconds. Agents without terminals stall too, for example after a usage limit.

## What good looks like

- An agent that never starts on a message is recovered or replaced within minutes, with
  the message intact and nobody pressing anything.
- An agent that stops without reporting, or sits idle with messages waiting, is handled
  the same way.
- After a usage limit, work continues on another account or when the limit resets. Moving a
  stuck lead that has no terminal to another account takes a Restart lead press.
- A message left typed but unsent in an agent's terminal gets sent without Collin.
- No card tells Collin that an agent is stuck, missed a message or has messages waiting.
- If the lead itself gets stuck, one card offers Restart lead, and pressing it works.
- It works the same for agents with and without terminals.

## Not doing

- Restarting a stuck lead automatically. That is its own thread, "Restart a stuck lead
  automatically without losing messages".
- Removing terminals, or switching every project to agents without them. The design for
  that is saved for later.
- Promising that nothing ever stops: AI providers go down and accounts run out. Those
  stops are handled as far as possible without Collin.

## Constraints

- Wheelchair runs on Linux, Macs and Windows through WSL.
- Recovery never loses work, sends the same message to be acted on twice, or stops an
  agent that is quietly working.

## Approval record

- Approval card `72a8239b-2e1b-8e8f-d06d-e976e41f4799` for PLAN.md at commit 8a42cd5b8a3732ee1c4ef659d8f7596bea42ed58 (capped review; checks C1, C3, C5, C7, C8, C9 carried).
- Build accepted: approval 72a8239b-2e1b-8e8f-d06d-e976e41f4799
