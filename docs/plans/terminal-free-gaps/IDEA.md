---
slug: terminal-free-gaps
status: confirmed
mode: thorough
created: 2026-12-26
---

# Every project can run its agents without terminals

The north star. Written before any design questions, confirmed by the user, then held
stable while PLAN.md churns.

## What we're building

Wheelchair can run agents without terminals, but only in some projects, for some agents and
on some machines. This round removes those limits, so any project can run all its agents that
way once it is turned on.

It is round 2 of three. Round 1 made a finished helper's report arrive promptly (PR #446).
Round 3 makes running without terminals the default everywhere.

## Why — the problem

Terminal-free agents began as a trial. Turning them on for every project today would refuse
or weaken some of them:

- A project made of several repos works only if it is the one group listed on the machine.
- Agents that write code, and agents that check it, run without terminals only in one kind of
  build, and most AIs also need a Linux-only sandbox program. Macs and some Linux machines
  lose them.
- Agents that write or check code do not get the project's own tools, and no terminal-free
  agent gets the tools listed in the project's `.mcp.json`.
- When an agent cannot run without a terminal, it is refused and nothing else is tried.
- A Codex program that is too old fails without saying plainly that it needs an update.
- Kimi agents are only told that a report is waiting; they get it when their turn ends.

## What good looks like

- In a project where terminal-free agents are turned on, every agent role runs without a
  terminal, whether the project is one repo or several.
- It works on Linux, Macs and Windows through WSL.
- Agents have the same tools and the same access they have in a terminal today.
- An agent that cannot run without a terminal does not leave the work stopped, and any
  message about it says what to do, such as updating Codex.
- A Kimi agent gets a helper's report in the middle of its turn, exactly once.
- Projects where terminal-free agents are not turned on behave as they do today.

## Not doing

- Turning it on for more projects, new projects or new installs, or moving running threads
  over. That is round 3.
- Removing the terminal from account sign-in.
- Reports in the middle of an Antigravity turn: its current program does not offer it.

## Constraints

- Builds on round 1 and on the starting-branch work (PR #445).
- Agents never gain more access than they have in a terminal today.
- Each round has its own plan, pull request and OK.
