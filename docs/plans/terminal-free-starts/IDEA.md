---
slug: terminal-free-starts
status: confirmed
mode: thorough
created: 2026-12-27
---

# When an agent without a terminal cannot start

The north star. Written before any design questions, confirmed by the user, then held
stable while PLAN.md churns.

## What we're building

When an agent cannot start without a terminal, Wheelchair deals with it and says plainly what
happened, instead of leaving the user guessing. It also stops hiding from agents why
Wheelchair turned a request down, and lets Kimi get a helper's report while it works.

It is round 4 of five. Round 3 gave agents without terminals their project tools (PR #448).
Round 5 makes running without terminals the default everywhere.

## Why — the problem

- An agent that cannot start without a terminal is refused. Nothing else is tried, and the
  thread often shows nothing the user can act on.
- When an AI's program is too old, the message does not say to update it.
- Agents get "could not confirm this operation" even for a plain refusal, so they cannot fix it.
- Kimi gets a helper's report only after it stops working.

## What good looks like

- A failed start leads to a working agent or to one clear message with a next step.
- A message about an old program names the program to update.
- An agent whose request is turned down gets the real reason.
- Kimi gets a helper's report during its turn.
- Projects where terminal-free agents are not turned on behave as they do today.

## Not doing

- Turning it on for more projects, new projects or new installs, or moving running threads
  over. That is round 5, along with the fuller Mac check and problem-report details.
- Tool servers a person set up only for themselves, the AIs' built-in helper agents, and Claude
  and Pi skills. Settled before round 5.
- Removing the terminal from account sign-in.
- Reports in the middle of an Antigravity turn: its current program does not offer it.

## Constraints

- One request never starts two agents.
- Agents never gain more access than they have in a terminal today.
- Live tests may use any account that is already signed in, including the work Claude account.
- Each round has its own plan, pull request and OK.

Build accepted: approval 2e251e39-f43d-dcc1-c7e0-1a6ef41cd5cb
