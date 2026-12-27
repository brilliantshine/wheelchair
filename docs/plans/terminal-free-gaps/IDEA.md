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

It is round 2 of four. Round 1 made a finished helper's report arrive promptly (PR #446).
Round 3 covers project tool servers, the Windows setup, agents that
cannot start and Kimi's mid-turn reports. Round 4 makes running
without terminals the default everywhere.

## Why — the problem

Terminal-free agents began as a trial. Turning them on for every project today would refuse
or weaken some of them:

- A project made of several repos works only if it is the one group listed on the machine.
- Agents that write code, and agents that check it, run without terminals only in one kind of
  build, and most AIs also need a Linux-only sandbox program. Macs and some Linux machines
  lose them.
- Agents that write or check code do not get the script tools in the project's tools folder.

## What good looks like

- In a project where terminal-free agents are turned on, every agent role runs without a
  terminal, whether the project is one repo or several.
- It works on Linux, Macs and Windows through WSL.
- Agents have the same command line and file access they have in a terminal today, and the same
  script tools from the project's tools folder.
- Projects where terminal-free agents are not turned on behave as they do today.

## Not doing

- Tool servers, from a project's `.mcp.json` or its tools folder, and the Windows setup such as
  Unity tools. That is round 3 (card 596927b6-2500-fe75-5fd2-b54a5aa13b48). Agents on WSL still
  run in this round.
- What happens when an agent cannot start without a terminal, "update this program" messages,
  and Kimi getting a report mid-turn. That is round 3 (split off on card
  ee29da49-b66d-0d68-8389-4de9b04f0001).
- Tool servers a person set up only for themselves, on AIs that do not load them on their own,
  and the AIs' built-in helper agents. Settled before round 4 (card
  4a951034-9e90-df79-7e09-e4d8b16cce41).
- Turning it on for more projects, new projects or new installs, or moving running threads
  over. That is round 4.
- Removing the terminal from account sign-in.
- Reports in the middle of an Antigravity turn: its current program does not offer it.

## Constraints

- Builds on round 1 and on the starting-branch work (PR #445).
- Agents never gain more access than they have in a terminal today.
- Each round has its own plan, pull request and OK.

## Log

Build accepted: approval c2430250-61cd-f0c1-7e2e-e3931b16cb81
