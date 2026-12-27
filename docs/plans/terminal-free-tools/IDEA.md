---
slug: terminal-free-tools
status: confirmed
mode: thorough
created: 2026-12-27
---

# Agents without terminals get their tools, and say so when they can't start

The north star. Written before any design questions, confirmed by the user, then held
stable while PLAN.md churns.

## What we're building

In projects where agents run without terminals, they still miss some tools their terminals
have, and one that cannot start is refused with little help. This round closes both gaps.

It is round 3 of four. Round 2 gave every agent role a command line, its AI's own file tools
and the script tools in a project's tools folder (PR #447). Round 4 makes running without
terminals the default everywhere.

## Why — the problem

- A project's tool servers, listed in `.mcp.json` or kept in its tools folder, do not load for
  an agent without a terminal.
- On Windows through WSL, these agents miss the Windows setup, such as Unity tools.
- They do not get the tools shared across all projects on a machine.
- When an agent cannot start without a terminal, for example because its program is too old,
  the launch is refused. Nothing takes over, and the message does not always say what to fix.
- A Kimi agent gets a helper's report only after it ends its turn.

## What good looks like

- An agent without a terminal has the same tool servers and shared tools it has in a terminal
  today, for each AI.
- On Windows through WSL it has the same Windows tools, including Unity.
- When an agent cannot start without a terminal, what happens next is settled and predictable,
  and Collin is told what is wrong and what to do, such as "update Codex".
- A Kimi agent receives a helper's report while it is still working.
- Projects where terminal-free agents are not turned on behave as they do today.

## Not doing

- Turning it on for more projects, new projects or new installs, or moving running threads
  over. That is round 4, along with the fuller Mac check and problem-report details.
- Tool servers a person set up only for themselves, on AIs that do not load them on their own,
  the AIs' built-in helper agents, and Claude and Pi skills. Settled before round 4.
- Removing the terminal from account sign-in.
- Reports in the middle of an Antigravity turn: its current program does not offer it.

## Constraints

- Agents never gain more access than they have in a terminal today.
- A tool's key never appears in chat, logs, a program's arguments or a file others can read.
- Real tests use the WSL machine for Windows. No Mac is available, so Macs rely on GitHub's
  Mac checks.
- Live tests use Collin's personal Claude account, not the work one.
- Each round has its own plan, pull request and OK.
